import { useCallback, useEffect, useRef, useState } from 'react';
import { AuctionRelayEngine } from '../../shared/auctionEngine.ts';
import {
  AUCTIONEER_NAME,
  ERA_LABEL,
  ESTATE_LOTS,
  HOUSE_NAME,
  createInitialMetrics,
  getWelcomeGreeting
} from '../../shared/auctionCatalog.ts';
import {
  type AuctionLedgerRecord,
  type AuctionSnapshot,
  type ConversationRelayInbound,
  type ConversationRelayOutbound,
  type OpsFeedEvent,
  type TranscriptEntry,
  type WireFrameLog,
  scrubAuctionObject
} from '../../shared/protocol.ts';

const DEFAULT_SNAPSHOT: AuctionSnapshot = {
  sessionId: 'ah28-standby-001',
  callSid: 'CA00000000000000000000000000001928',
  callerMasked: '+1***1928',
  status: 'idle',
  mood: 'composed',
  metrics: createInitialMetrics(),
  activeLot: ESTATE_LOTS[0],
  revealedClues: [],
  resolutions: [],
  history: [
    {
      turn: 0,
      lotNumber: 1,
      currentBid: 18_000,
      bankroll: 100_000,
      hammerTension: 25,
      provenanceScore: 52,
      event: 'ROSTRUM_STANDBY'
    }
  ],
  dtmfHistory: [],
  bargeInCount: 0,
  turnCount: 0,
  ending: null,
  endingReason: null,
  handoffPayload: null,
  lastInterruptedUtterance: null
};

const FALLBACK_TWIML = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect action="https://auctionhouse-1928.onrender.com/auction-ledger" method="POST">
    <ConversationRelay url="wss://auctionhouse-1928.onrender.com/ws/conversation-relay" welcomeGreeting="${getWelcomeGreeting()}" dtmfDetection="true" interruptible="true" voice="Google.en-US-Chirp3-HD-Charon" transcriptionProvider="Deepgram">
      <Parameter name="house" value="${HOUSE_NAME}" />
      <Parameter name="auctioneer" value="${AUCTIONEER_NAME}" />
      <Parameter name="era" value="${ERA_LABEL}" />
    </ConversationRelay>
  </Connect>
</Response>`;

function nowStamp(): string {
  const d = new Date();
  return [
    String(d.getHours()).padStart(2, '0'),
    String(d.getMinutes()).padStart(2, '0'),
    String(d.getSeconds()).padStart(2, '0')
  ].join(':');
}

export interface AuctionSessionHook {
  snapshot: AuctionSnapshot;
  transcript: TranscriptEntry[];
  wireFrames: WireFrameLog[];
  ledgerRecords: AuctionLedgerRecord[];
  streamingText: string;
  isStreaming: boolean;
  transportMode: 'live-ws' | 'browser-relay';
  twimlPreview: string;
  ttsEnabled: boolean;
  micEnabled: boolean;
  micSupported: boolean;
  setTtsEnabled: (next: boolean) => void;
  toggleMic: () => void;
  startCall: () => void;
  sendPrompt: (text: string) => void;
  sendDtmf: (digit: string) => void;
  triggerInterrupt: () => void;
  triggerOutboundTest: (phone: string) => Promise<string>;
}

export function useAuctionSession(): AuctionSessionHook {
  const [snapshot, setSnapshot] = useState<AuctionSnapshot>(DEFAULT_SNAPSHOT);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [wireFrames, setWireFrames] = useState<WireFrameLog[]>([]);
  const [ledgerRecords, setLedgerRecords] = useState<AuctionLedgerRecord[]>([]);
  const [streamingText, setStreamingText] = useState<string>('');
  const [transportMode, setTransportMode] = useState<'live-ws' | 'browser-relay'>('browser-relay');
  const [twimlPreview, setTwimlPreview] = useState<string>(FALLBACK_TWIML);
  const [ttsEnabled, setTtsEnabledState] = useState<boolean>(false);
  const [micEnabled, setMicEnabled] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const opsWsRef = useRef<WebSocket | null>(null);
  const localEngineRef = useRef<AuctionRelayEngine | null>(null);
  const streamBufferRef = useRef<string>('');
  const streamStartAtRef = useRef<number>(0);
  const ttsEnabledRef = useRef<boolean>(false);
  const wireSeqRef = useRef<number>(0);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const lastLoggedSessionRef = useRef<string | null>(null);

  const micSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  const speakText = useCallback((text: string) => {
    if (!ttsEnabledRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.02;
      utter.pitch = 0.94;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors in restricted environments
    }
  }, []);

  const cancelTts = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const setTtsEnabled = useCallback(
    (next: boolean) => {
      ttsEnabledRef.current = next;
      setTtsEnabledState(next);
      if (!next) {
        cancelTts();
      }
    },
    [cancelTts]
  );

  const archiveSettlement = useCallback(
    async (
      handoff: NonNullable<AuctionSnapshot['handoffPayload']>,
      mode: 'live-ws' | 'browser-relay'
    ) => {
      const logKey = `${handoff.sessionId}:${handoff.outcome}`;
      if (lastLoggedSessionRef.current === logKey) return;
      lastLoggedSessionRef.current = logKey;

      if (mode === 'live-ws') {
        try {
          const res = await fetch('/auction-ledger', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(handoff)
          });
          if (res.ok) {
            const data = (await res.json()) as { record?: AuctionLedgerRecord };
            if (data.record) {
              setLedgerRecords((prev) => [data.record!, ...prev].slice(0, 20));
              return;
            }
          }
        } catch {
          // Fall back to local archive entry
        }
      }

      setLedgerRecords((prev) => [
        {
          ledgerId: `SV28-${String(prev.length + 1).padStart(3, '0')}`,
          callSid: handoff.callSid,
          receivedAt: handoff.timestamp,
          settlement: scrubAuctionObject(handoff as unknown as Record<string, unknown>)
        },
        ...prev
      ].slice(0, 20));
    },
    []
  );

  const initBrowserEngine = useCallback(() => {
    localEngineRef.current?.abortActiveSpeech();
    const engine = new AuctionRelayEngine(
      {
        onOutboundFrame: (frame: ConversationRelayOutbound) => {
          if (frame.type === 'text') {
            if (!streamBufferRef.current) {
              streamStartAtRef.current = Date.now();
            }
            streamBufferRef.current += frame.token;
            setStreamingText(streamBufferRef.current);

            if (frame.last) {
              const completed = streamBufferRef.current;
              streamBufferRef.current = '';
              setStreamingText('');
              speakText(completed);
            }
          } else if (frame.type === 'end') {
            streamBufferRef.current = '';
            setStreamingText('');
          }
        },
        onOpsEvent: (ev: OpsFeedEvent) => {
          if (ev.kind === 'snapshot' && ev.snapshot) {
            setSnapshot(ev.snapshot);
          } else if (ev.kind === 'transcript' && ev.transcriptEntry) {
            setTranscript((prev) => [...prev, ev.transcriptEntry!]);
          } else if (ev.kind === 'wire' && ev.wireFrame) {
            setWireFrames((prev) => [...prev.slice(-119), ev.wireFrame!]);
          } else if (ev.kind === 'handoff' && ev.handoff) {
            void archiveSettlement(ev.handoff, 'browser-relay');
          }
        }
      },
      { tokenDelayMs: 22 }
    );
    localEngineRef.current = engine;
    return engine;
  }, [archiveSettlement, speakText]);

  useEffect(() => {
    let cancelled = false;
    const isStaticHost =
      typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:');

    if (isStaticHost) {
      initBrowserEngine();
      return;
    }

    const detectServer = async () => {
      try {
        const res = await fetch('/api/health', { signal: AbortSignal.timeout(1200) });
        if (!res.ok) throw new Error('Health not ok');
        if (cancelled) return;
        setTransportMode('live-ws');

        try {
          const twRes = await fetch('/twiml', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'CallSid=CA_ROSTRUM_PREVIEW&From=%2B15550191928'
          });
          if (twRes.ok && !cancelled) {
            setTwimlPreview(await twRes.text());
          }
        } catch {
          // keep fallback TwiML
        }

        try {
          const logsRes = await fetch('/auction-ledger');
          if (logsRes.ok && !cancelled) {
            const payload = (await logsRes.json()) as { records?: AuctionLedgerRecord[] };
            if (payload.records) setLedgerRecords(payload.records);
          }
        } catch {
          // ignore
        }

        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const opsWs = new WebSocket(`${wsProto}//${window.location.host}/ws/ops-feed`);
        opsWsRef.current = opsWs;
        opsWs.onmessage = (event) => {
          try {
            const ev = JSON.parse(event.data as string) as OpsFeedEvent;
            if (ev.kind === 'snapshot' && ev.snapshot) {
              setSnapshot(ev.snapshot);
            } else if (ev.kind === 'transcript' && ev.transcriptEntry) {
              setTranscript((prev) => [...prev, ev.transcriptEntry!]);
            } else if (ev.kind === 'wire' && ev.wireFrame) {
              setWireFrames((prev) => [...prev.slice(-119), ev.wireFrame!]);
            } else if (ev.kind === 'handoff' && ev.handoff) {
              void archiveSettlement(ev.handoff, 'live-ws');
            }
          } catch {
            // ignore malformed frame
          }
        };
      } catch {
        if (!cancelled) {
          setTransportMode('browser-relay');
          initBrowserEngine();
        }
      }
    };

    void detectServer();

    return () => {
      cancelled = true;
      wsRef.current?.close();
      opsWsRef.current?.close();
      localEngineRef.current?.abortActiveSpeech();
      recognitionRef.current?.stop();
    };
  }, [archiveSettlement, initBrowserEngine]);

  const sendLiveFrame = useCallback((frame: ConversationRelayInbound) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(frame));
    }
  }, []);

  const startCall = useCallback(() => {
    cancelTts();
    streamBufferRef.current = '';
    setStreamingText('');
    setTranscript([]);
    setWireFrames([]);
    lastLoggedSessionRef.current = null;

    const callSid = `CA${Date.now().toString(16).padEnd(32, '8').slice(0, 32)}`;
    const sessionId = `ah28-${Math.random().toString(36).slice(2, 7)}`;
    const setupFrame: ConversationRelayInbound = {
      type: 'setup',
      sessionId,
      callSid,
      from: '+15550191928',
      to: '+15550101928',
      direction: 'inbound',
      callerName: 'Line 1 Telephone Bidder'
    };

    if (transportMode === 'live-ws') {
      wsRef.current?.close();
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProto}//${window.location.host}/ws/conversation-relay`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify(setupFrame));
      };
      ws.onmessage = (event) => {
        try {
          const frame = JSON.parse(event.data as string) as ConversationRelayOutbound;
          if (frame.type === 'text') {
            if (!streamBufferRef.current) {
              streamStartAtRef.current = Date.now();
            }
            streamBufferRef.current += frame.token;
            setStreamingText(streamBufferRef.current);
            if (frame.last) {
              const completed = streamBufferRef.current;
              streamBufferRef.current = '';
              setStreamingText('');
              speakText(completed);
            }
          } else if (frame.type === 'end') {
            streamBufferRef.current = '';
            setStreamingText('');
          }
        } catch {
          // ignore
        }
      };
      return;
    }

    const engine = initBrowserEngine();
    void engine.handleInbound(setupFrame);
  }, [cancelTts, initBrowserEngine, speakText, transportMode]);

  const sendPrompt = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      const frame: ConversationRelayInbound = {
        type: 'prompt',
        voicePrompt: cleaned,
        lang: 'en-US',
        last: true
      };
      if (transportMode === 'live-ws') {
        sendLiveFrame(frame);
      } else {
        const engine = localEngineRef.current ?? initBrowserEngine();
        void engine.handleInbound(frame);
      }
    },
    [initBrowserEngine, sendLiveFrame, transportMode]
  );

  const sendDtmf = useCallback(
    (digit: string) => {
      const frame: ConversationRelayInbound = {
        type: 'dtmf',
        digit
      };
      if (transportMode === 'live-ws') {
        sendLiveFrame(frame);
      } else {
        const engine = localEngineRef.current ?? initBrowserEngine();
        void engine.handleInbound(frame);
      }
    },
    [initBrowserEngine, sendLiveFrame, transportMode]
  );

  const triggerInterrupt = useCallback(() => {
    cancelTts();
    const partial = streamBufferRef.current || '(Sterling mid-gavel countdown)';
    const duration = streamStartAtRef.current
      ? Math.max(120, Date.now() - streamStartAtRef.current)
      : 420;
    streamBufferRef.current = '';
    setStreamingText('');

    const frame: ConversationRelayInbound = {
      type: 'interrupt',
      utteranceUntilInterrupt: partial,
      durationUntilInterruptMs: duration
    };

    if (transportMode === 'live-ws') {
      sendLiveFrame(frame);
    } else {
      const engine = localEngineRef.current ?? initBrowserEngine();
      void engine.handleInbound(frame);
    }
  }, [cancelTts, initBrowserEngine, sendLiveFrame, transportMode]);

  const toggleMic = useCallback(() => {
    if (!micSupported) return;
    if (micEnabled) {
      recognitionRef.current?.stop();
      setMicEnabled(false);
      return;
    }

    const SpeechRecCtor = ((window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        })
      | undefined;

    if (!SpeechRecCtor) return;
    const rec = new SpeechRecCtor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (ev) => {
      const latest = ev.results[ev.results.length - 1];
      if (latest && latest.isFinal) {
        const spoken = latest[0]?.transcript?.trim();
        if (spoken) {
          if (streamBufferRef.current) {
            triggerInterrupt();
          }
          sendPrompt(spoken);
        }
      }
    };
    rec.onerror = () => setMicEnabled(false);
    rec.onend = () => setMicEnabled(false);
    recognitionRef.current = rec;
    rec.start();
    setMicEnabled(true);
  }, [micEnabled, micSupported, sendPrompt, triggerInterrupt]);

  const triggerOutboundTest = useCallback(
    async (phone: string): Promise<string> => {
      const cleaned = phone.trim();
      if (transportMode !== 'live-ws') {
        const wireLog: WireFrameLog = {
          id: `wire-dry-${Date.now()}`,
          seq: ++wireSeqRef.current,
          direction: 'out',
          frameType: 'outbound-dry-run',
          payload: {
            type: 'text',
            token: `Dry-run TwiML dispatch preview for ${cleaned || '+15550191928'}`,
            last: true
          },
          timestamp: nowStamp()
        };
        setWireFrames((prev) => [...prev.slice(-119), wireLog]);
        return 'Browser Relay mode: start local server to test /api/outbound-call.';
      }
      const res = await fetch('/api/outbound-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: cleaned })
      });
      const data = (await res.json()) as { mode?: string; note?: string; error?: string };
      if (!res.ok) {
        return data.error || 'Outbound call validation failed.';
      }
      return data.note || `Dispatch mode: ${data.mode}`;
    },
    [transportMode]
  );

  return {
    snapshot,
    transcript,
    wireFrames,
    ledgerRecords,
    streamingText,
    isStreaming: streamingText.length > 0,
    transportMode,
    twimlPreview,
    ttsEnabled,
    micEnabled,
    micSupported,
    setTtsEnabled,
    toggleMic,
    startCall,
    sendPrompt,
    sendDtmf,
    triggerInterrupt,
    triggerOutboundTest
  };
}
