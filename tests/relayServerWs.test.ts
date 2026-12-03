import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createAuctionServer, type AuctionServerHandle } from '../server/index.ts';
import { AuctionRelayEngine } from '../shared/auctionEngine.ts';
import type { ConversationRelayOutbound, OpsFeedEvent } from '../shared/protocol.ts';

function waitForFrames<T>(
  list: T[],
  predicate: (items: T[]) => boolean,
  timeoutMs = 3000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate(list)) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timed out waiting for frames; received ${list.length}`));
      }
    }, 15);
  });
}

describe('AuctionRelayEngine AbortController & Live Express/WS Server', () => {
  const handles: AuctionServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('aborts mid-stream TTS immediately via AbortController when interrupt arrives', async () => {
    const outbound: ConversationRelayOutbound[] = [];
    const engine = new AuctionRelayEngine(
      { onOutboundFrame: (f) => outbound.push(f) },
      { tokenDelayMs: 40 }
    );

    const setupPromise = engine.handleInbound({
      type: 'setup',
      sessionId: 'ah28-abort-1',
      callSid: 'CA11111111111111111111111111111111',
      from: '+15550191928',
      to: '+15550101928',
      direction: 'inbound'
    });

    await new Promise((r) => setTimeout(r, 95));
    await engine.handleInbound({
      type: 'interrupt',
      utteranceUntilInterrupt: 'Sterling and Vance Auction Hall',
      durationUntilInterruptMs: 95
    });
    await setupPromise;

    const textFrames = outbound.filter((f) => f.type === 'text');
    expect(textFrames.length).toBeGreaterThan(0);
    expect(textFrames.some((f) => f.type === 'text' && f.last === true)).toBe(false);
    expect(engine.getSnapshot().bargeInCount).toBe(1);
    expect(engine.getSnapshot().lastInterruptedUtterance).toContain('Sterling');
  });

  it('reduces hammer tension on interrupt barge-in', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await engine.handleInbound({
      type: 'setup',
      sessionId: 'ah28-tension',
      callSid: 'CA22222222222222222222222222222222',
      from: '+15550191928',
      to: '+15550101928',
      direction: 'inbound'
    });
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $32,000' });
    const tensionBefore = engine.getSnapshot().metrics.hammerTension;
    await engine.handleInbound({
      type: 'interrupt',
      utteranceUntilInterrupt: 'Going twice',
      durationUntilInterruptMs: 180
    });
    expect(engine.getSnapshot().metrics.hammerTension).toBeLessThan(tensionBefore);
  });

  it('aborts in-flight LLM adapter via AbortSignal when interrupted', async () => {
    let abortedObserved = false;
    const engine = new AuctionRelayEngine(
      { onOutboundFrame: () => {} },
      {
        tokenDelayMs: 5,
        llmAdapter: {
          name: 'slow-mock',
          generateReply: ({ signal }) =>
            new Promise((resolve) => {
              signal?.addEventListener('abort', () => {
                abortedObserved = true;
                resolve(null);
              });
            })
        }
      }
    );

    await engine.handleInbound({
      type: 'setup',
      sessionId: 'ah28-llm-abort',
      callSid: 'CA33333333333333333333333333333333',
      from: '+15550191928',
      to: '+15550101928',
      direction: 'inbound'
    });

    const promptPromise = engine.handleInbound({
      type: 'prompt',
      voicePrompt: 'Status on Lot 1'
    });
    await new Promise((r) => setTimeout(r, 25));
    await engine.handleInbound({
      type: 'interrupt',
      utteranceUntilInterrupt: 'Hold',
      durationUntilInterruptMs: 25
    });
    await promptPromise;
    expect(abortedObserved).toBe(true);
  });

  it('serves GET /api/health, GET /api/sessions, and POST /twiml with wss upgrade origin', async () => {
    const srv = await createAuctionServer({ port: 0, tokenDelayMs: 0 });
    handles.push(srv);
    const base = `http://127.0.0.1:${srv.port}`;

    const healthRes = await fetch(`${base}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string; service: string };
    expect(healthJson.status).toBe('ok');
    expect(healthJson.service).toBe('auctionhouse-1928');

    const twimlRes = await fetch(`${base}/twiml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'auctionhouse.example.com'
      },
      body: 'CallSid=CA99999999999999999999999999991928&From=%2B15550191928'
    });
    expect(twimlRes.status).toBe(200);
    const xml = await twimlRes.text();
    expect(xml).toContain('<ConversationRelay');
    expect(xml).toContain('wss://auctionhouse.example.com/ws/conversation-relay');
    expect(xml).toContain('https://auctionhouse.example.com/auction-ledger');

    const sessRes = await fetch(`${base}/api/sessions`);
    expect(sessRes.status).toBe(200);
  });

  it('validates E.164 phone and returns dry-run preview on POST /api/outbound-call', async () => {
    const srv = await createAuctionServer({ port: 0, tokenDelayMs: 0 });
    handles.push(srv);
    const base = `http://127.0.0.1:${srv.port}`;

    const badRes = await fetch(`${base}/api/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: 'invalid-phone' })
    });
    expect(badRes.status).toBe(400);

    const okRes = await fetch(`${base}/api/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '+15550191928' })
    });
    expect(okRes.status).toBe(200);
    const data = (await okRes.json()) as { mode: string; wouldCall: string };
    expect(data.mode).toBe('dry-run-preview');
    expect(data.wouldCall).toBe('+15550191928');
  });

  it('handles live WS /ws/conversation-relay setup, prompt, dtmf, interrupt, and /ws/ops-feed', async () => {
    const srv = await createAuctionServer({ port: 0, tokenDelayMs: 12 });
    handles.push(srv);

    const opsEvents: OpsFeedEvent[] = [];
    const opsWs = new WebSocket(`ws://127.0.0.1:${srv.port}/ws/ops-feed`);
    opsWs.on('message', (raw) => {
      opsEvents.push(JSON.parse(raw.toString('utf8')) as OpsFeedEvent);
    });
    await new Promise<void>((resolve) => opsWs.once('open', resolve));

    const relayFrames: ConversationRelayOutbound[] = [];
    const relayWs = new WebSocket(`ws://127.0.0.1:${srv.port}/ws/conversation-relay`);
    relayWs.on('message', (raw) => {
      relayFrames.push(JSON.parse(raw.toString('utf8')) as ConversationRelayOutbound);
    });
    await new Promise<void>((resolve) => relayWs.once('open', resolve));

    relayWs.send(
      JSON.stringify({
        type: 'setup',
        sessionId: 'ah28-live-ws',
        callSid: 'CA44444444444444444444444444444444',
        from: '+15550191928',
        to: '+15550101928',
        direction: 'inbound'
      })
    );

    await waitForFrames(relayFrames, (list) =>
      list.some((f) => f.type === 'text' && f.last === true)
    );

    relayWs.send(JSON.stringify({ type: 'dtmf', digit: '3' }));
    await waitForFrames(opsEvents, (list) =>
      list.some((ev) => ev.kind === 'snapshot' && ev.snapshot?.metrics.inspectionStep === 1)
    );

    relayWs.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Bid $32,000' }));
    await new Promise((r) => setTimeout(r, 35));
    relayWs.send(
      JSON.stringify({
        type: 'interrupt',
        utteranceUntilInterrupt: 'Line 1 bids',
        durationUntilInterruptMs: 35
      })
    );

    await waitForFrames(opsEvents, (list) =>
      list.some((ev) => ev.kind === 'snapshot' && ev.snapshot?.bargeInCount === 1)
    );

    expect(srv.getSessions().length).toBe(1);
    relayWs.close();
    opsWs.close();
  });

  it('handles malformed JSON over WS without crashing server', async () => {
    const srv = await createAuctionServer({ port: 0, tokenDelayMs: 0 });
    handles.push(srv);
    const frames: ConversationRelayOutbound[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws/conversation-relay`);
    ws.on('message', (raw) => {
      frames.push(JSON.parse(raw.toString('utf8')) as ConversationRelayOutbound);
    });
    await new Promise<void>((resolve) => ws.once('open', resolve));
    ws.send('{bad-json');
    await waitForFrames(frames, (list) => list.length > 0);
    expect(frames[0].type).toBe('text');
    ws.close();
  });

  it('persists redacted settlements on POST /auction-ledger and serves GET /auction-ledger', async () => {
    const srv = await createAuctionServer({ port: 0, tokenDelayMs: 0 });
    handles.push(srv);
    const base = `http://127.0.0.1:${srv.port}`;

    const postRes = await fetch(`${base}/auction-ledger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outcome: 'MASTER_COLLECTION',
        callSid: 'CA55555555555555555555555555555555',
        from: '+14155550199',
        summary: 'Contact bidder@example.com for estate pickup.'
      })
    });
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as {
      ledgerId: string;
      record: { settlement: Record<string, unknown> };
    };
    expect(created.ledgerId).toMatch(/^SV28-/);
    expect(created.record.settlement.from).toBe('+1***0199');
    expect(created.record.settlement.summary).toContain('[REDACTED_EMAIL]');

    const getRes = await fetch(`${base}/auction-ledger`);
    expect(getRes.status).toBe(200);
    const list = (await getRes.json()) as { records: unknown[] };
    expect(list.records).toHaveLength(1);
  });

  it('returns TwiML <Say><Hangup/> when Twilio posts form-encoded Connect action to /auction-ledger', async () => {
    const srv = await createAuctionServer({ port: 0, tokenDelayMs: 0 });
    handles.push(srv);
    const base = `http://127.0.0.1:${srv.port}`;

    const handoffJson = JSON.stringify({ outcome: 'FORGERY_TRAP', sessionId: 's-99' });
    const formBody = new URLSearchParams({
      CallSid: 'CA66666666666666666666666666666666',
      HandoffData: handoffJson
    }).toString();

    const res = await fetch(`${base}/auction-ledger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody
    });
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('<Say>');
    expect(xml).toContain('forgery');
    expect(xml).toContain('<Hangup/>');
  });

  it('returns 404 JSON for unknown HTTP paths', async () => {
    const srv = await createAuctionServer({ port: 0, tokenDelayMs: 0 });
    handles.push(srv);
    const res = await fetch(`http://127.0.0.1:${srv.port}/nonexistent-route`);
    expect(res.status).toBe(404);
  });
});
