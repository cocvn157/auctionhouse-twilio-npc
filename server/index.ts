import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { AuctionRelayEngine, createEnvLlmAdapter } from '../shared/auctionEngine.ts';
import {
  type AuctionHandoffPayload,
  type AuctionLedgerRecord,
  type AuctionSnapshot,
  type ConversationRelayInbound,
  type OpsFeedEvent,
  scrubAuctionObject
} from '../shared/protocol.ts';
import {
  buildAuctionEndTwiML,
  buildConversationRelayTwiML,
  parseRequestPayload
} from './twiml.ts';

export interface ServerOptions {
  port?: number;
  host?: string;
  tokenDelayMs?: number;
  staticDir?: string;
}

export interface AuctionServerHandle {
  server: http.Server;
  port: number;
  close: () => Promise<void>;
  getSessions: () => AuctionSnapshot[];
  getLedgerRecords: () => AuctionLedgerRecord[];
}

function inferPublicOrigin(req: http.IncomingMessage, fallbackPort: number): {
  httpOrigin: string;
  wsOrigin: string;
} {
  const protoHeader = (req.headers['x-forwarded-proto'] as string) || 'http';
  const proto = protoHeader.split(',')[0].trim();
  const hostHeader =
    (req.headers['x-forwarded-host'] as string) ||
    req.headers.host ||
    `127.0.0.1:${fallbackPort}`;
  const wsProto = proto === 'https' ? 'wss' : 'ws';
  return {
    httpOrigin: `${proto}://${hostHeader}`,
    wsOrigin: `${wsProto}://${hostHeader}`
  };
}

export async function createAuctionServer(
  options: ServerOptions = {}
): Promise<AuctionServerHandle> {
  const port = options.port ?? Number(process.env.PORT || 8787);
  const host = options.host ?? '127.0.0.1';
  const tokenDelayMs = options.tokenDelayMs ?? 18;
  const startedAt = Date.now();

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const staticDir = options.staticDir ?? path.resolve(__dirname, '../dist');

  const engines = new Map<string, AuctionRelayEngine>();
  const opsClients = new Set<WebSocket>();
  const relaySockets = new Set<WebSocket>();
  const ledgerRecords: AuctionLedgerRecord[] = [];
  let totalCalls = 0;

  const broadcastOps = (event: OpsFeedEvent) => {
    const serialized = JSON.stringify(event);
    for (const client of opsClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(express.text({ type: '*/*', limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      service: 'auctionhouse-1928',
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      activeSessions: engines.size,
      totalCalls,
      ledgerCount: ledgerRecords.length
    });
  });

  app.get('/api/sessions', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sessions = Array.from(engines.values()).map((engine) => engine.getSnapshot());
    res.json({ sessions, ledgerRecords: ledgerRecords.slice(-20) });
  });

  app.get('/auction-ledger', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ records: [...ledgerRecords].reverse() });
  });

  app.post('/twiml', (req, res) => {
    try {
      const raw = typeof req.body === 'string' ? req.body : '';
      const body = parseRequestPayload(raw, req.headers['content-type'] || '');
      const { httpOrigin, wsOrigin } = inferPublicOrigin(req, port);
      const xml = buildConversationRelayTwiML({
        wsUrl: `${wsOrigin}/ws/conversation-relay`,
        ledgerActionUrl: `${httpOrigin}/auction-ledger`,
        customParameters: {
          callSid: body.CallSid || 'CA-LOCAL-1928',
          callerFrom: body.From || 'unknown'
        }
      });
      res.status(200).type('application/xml; charset=utf-8').send(xml);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/auction-ledger', (req, res) => {
    try {
      const raw = typeof req.body === 'string' ? req.body : '';
      const contentType = (req.headers['content-type'] || '').toLowerCase();
      const isJsonRequest =
        contentType.includes('application/json') || raw.trim().startsWith('{');

      let parsedSettlement: Record<string, unknown> = {};
      let callSid = 'CA-UNKNOWN-1928';
      let isTwilioActionForm = false;

      if (isJsonRequest) {
        const parsed = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
        callSid = typeof parsed.callSid === 'string' ? parsed.callSid : callSid;
        parsedSettlement = parsed;
      } else {
        const form = parseRequestPayload(raw, contentType);
        isTwilioActionForm = true;
        callSid = form.CallSid || callSid;
        const handoffStr = form.HandoffData || form.handoffData;
        if (handoffStr) {
          try {
            parsedSettlement = JSON.parse(handoffStr) as Record<string, unknown>;
          } catch {
            parsedSettlement = { raw: handoffStr };
          }
        } else {
          parsedSettlement = form;
        }
      }

      const scrubbed = scrubAuctionObject(parsedSettlement);
      const record: AuctionLedgerRecord = {
        ledgerId: `SV28-${String(ledgerRecords.length + 1).padStart(3, '0')}`,
        callSid,
        receivedAt: new Date().toISOString(),
        settlement: scrubbed
      };
      ledgerRecords.push(record);
      if (ledgerRecords.length > 50) {
        ledgerRecords.shift();
      }

      if (typeof scrubbed.outcome === 'string') {
        broadcastOps({
          kind: 'handoff',
          sessionId: (scrubbed.sessionId as string) || callSid,
          handoff: scrubbed as unknown as AuctionHandoffPayload
        });
      }

      if (isTwilioActionForm) {
        const xml = buildAuctionEndTwiML(String(scrubbed.outcome || 'completed'));
        res.status(200).type('application/xml; charset=utf-8').send(xml);
        return;
      }

      res.status(201).json({
        status: 'settled',
        ledgerId: record.ledgerId,
        record
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/outbound-call', async (req, res) => {
    try {
      const raw = typeof req.body === 'string' ? req.body : '';
      const body = parseRequestPayload(raw, req.headers['content-type'] || '');
      const toNumber = (body.to || '').trim();
      if (!/^\+?[1-9]\d{6,14}$/.test(toNumber)) {
        res.status(400).json({ error: 'Provide a valid E.164 destination phone number.' });
        return;
      }
      const accountSid = process.env.TWILIO_ACCOUNT_SID;
      const authToken = process.env.TWILIO_AUTH_TOKEN;
      const fromNumber = process.env.TWILIO_FROM_NUMBER;
      const { httpOrigin } = inferPublicOrigin(req, port);
      const twimlUrl = `${process.env.PUBLIC_BASE_URL || httpOrigin}/twiml`;

      if (accountSid && authToken && fromNumber) {
        const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
        const form = new URLSearchParams({
          To: toNumber,
          From: fromNumber,
          Url: twimlUrl
        });
        const twilioRes = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: form.toString()
          }
        );
        const payload = (await twilioRes.json()) as Record<string, unknown>;
        res.status(twilioRes.ok ? 200 : 502).json({
          mode: 'live-twilio',
          twimlUrl,
          twilioResponse: payload
        });
        return;
      }

      res.status(200).json({
        mode: 'dry-run-preview',
        note: 'Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER to dispatch a live PSTN paddle call.',
        wouldCall: toNumber,
        twimlUrl
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  if (fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('/', (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const server = http.createServer(app);
  const relayWss = new WebSocketServer({ noServer: true });
  const opsWss = new WebSocketServer({ noServer: true });

  relayWss.on('connection', (ws) => {
    totalCalls += 1;
    relaySockets.add(ws);
    const localKey = `ah28-${totalCalls}-${Date.now()}`;
    const llmAdapter = createEnvLlmAdapter();

    const engine = new AuctionRelayEngine(
      {
        onOutboundFrame: (frame) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(frame));
          }
        },
        onOpsEvent: (event) => {
          broadcastOps(event);
        }
      },
      { tokenDelayMs, llmAdapter }
    );

    engines.set(localKey, engine);

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString('utf8')) as ConversationRelayInbound;
        // Do not await here so an incoming 'interrupt' aborts active TTS stream immediately
        void engine.handleInbound(parsed).catch((err) => {
          console.error('[ConversationRelay] engine error:', err);
        });
      } catch {
        ws.send(
          JSON.stringify({
            type: 'text',
            token: 'Rostrum relay frame unreadable.',
            last: true
          })
        );
      }
    });

    ws.on('close', () => {
      engine.abortActiveSpeech();
      relaySockets.delete(ws);
    });
  });

  opsWss.on('connection', (ws) => {
    opsClients.add(ws);
    const latest = Array.from(engines.values()).pop();
    if (latest) {
      ws.send(
        JSON.stringify({
          kind: 'snapshot',
          sessionId: latest.getSnapshot().sessionId,
          snapshot: latest.getSnapshot()
        } satisfies OpsFeedEvent)
      );
    }
    ws.on('close', () => {
      opsClients.delete(ws);
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/ws/conversation-relay') {
      relayWss.handleUpgrade(req, socket, head, (ws) => {
        relayWss.emit('connection', ws, req);
      });
      return;
    }
    if (pathname === '/ws/ops-feed') {
      opsWss.handleUpgrade(req, socket, head, (ws) => {
        opsWss.emit('connection', ws, req);
      });
      return;
    }
    socket.destroy();
  });

  await new Promise<void>((resolve) => {
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    port: boundPort,
    getSessions: () => Array.from(engines.values()).map((e) => e.getSnapshot()),
    getLedgerRecords: () => [...ledgerRecords],
    close: async () => {
      for (const engine of engines.values()) {
        engine.abortActiveSpeech();
      }
      for (const ws of relaySockets) {
        ws.terminate();
      }
      for (const ws of opsClients) {
        ws.terminate();
      }
      await new Promise<void>((resolve, reject) => {
        relayWss.close(() => {
          opsWss.close(() => {
            server.close((err) => (err ? reject(err) : resolve()));
          });
        });
      });
    }
  };
}

const isMainEntry =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainEntry) {
  createAuctionServer()
    .then(({ port }) => {
      console.log(`AuctionHouse 1928 server listening on http://127.0.0.1:${port}`);
    })
    .catch((err) => {
      console.error('Failed to start AuctionHouse 1928 server:', err);
      process.exit(1);
    });
}
