import {
  AUCTIONEER_NAME,
  ENDING_DETAILS,
  HOUSE_NAME,
  applyDtmfPaddle,
  closeCurrentLot,
  createInitialMetrics,
  deriveAuctioneerMood,
  deriveHammerStage,
  evaluatePortfolioEnding,
  evaluateVoiceTurn,
  formatUsd,
  getLotDefinition,
  getWelcomeGreeting
} from './auctionCatalog.ts';
import {
  type AuctionHandoffPayload,
  type AuctionMetrics,
  type AuctionSample,
  type AuctionSnapshot,
  type ConversationRelayInbound,
  type ConversationRelayOutbound,
  type EndingId,
  type LotResolution,
  type OpsFeedEvent,
  type TranscriptEntry,
  type WireFrameLog,
  maskPhoneNumber,
  scrubString,
  serializeHandoffData
} from './protocol.ts';

export interface LlmAdapter {
  name: string;
  generateReply(input: {
    prompt: string;
    snapshot: AuctionSnapshot;
    recentTranscript: TranscriptEntry[];
    signal?: AbortSignal;
  }): Promise<string | null>;
}

export interface EngineCallbacks {
  onOutboundFrame: (frame: ConversationRelayOutbound) => void;
  onOpsEvent?: (event: OpsFeedEvent) => void;
}

export interface EngineOptions {
  tokenDelayMs?: number;
  llmAdapter?: LlmAdapter | null;
}

function nowTimeLabel(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createEnvLlmAdapter(): LlmAdapter | null {
  const geminiKey = typeof process !== 'undefined' ? process.env?.GEMINI_API_KEY : undefined;
  const openAiKey = typeof process !== 'undefined' ? process.env?.OPENAI_API_KEY : undefined;
  const anthropicKey = typeof process !== 'undefined' ? process.env?.ANTHROPIC_API_KEY : undefined;

  if (geminiKey) {
    return {
      name: 'gemini-2.5-flash',
      async generateReply({ prompt, snapshot, signal }) {
        const system = [
          `You are ${AUCTIONEER_NAME} at ${HOUSE_NAME} in 1928 New York.`,
          `Active Lot #${snapshot.activeLot.lotNumber}: ${snapshot.activeLot.title}, Current Bid ${formatUsd(snapshot.metrics.currentBid)}, Caller Bankroll ${formatUsd(snapshot.metrics.bankroll)}, Hammer Stage ${snapshot.metrics.hammerStage}.`,
          `Speak in at most 2 crisp, period-accurate auctioneer sentences for voice synthesis. Plain text only, no markdown.`
        ].join(' ');
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: `${system}\n\nLine 1 Bidder: ${prompt}` }] }]
            })
          }
        );
        if (!res.ok) return null;
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
      }
    };
  }

  if (openAiKey) {
    return {
      name: 'gpt-4o-mini',
      async generateReply({ prompt, snapshot, signal }) {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openAiKey}`
          },
          signal,
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            max_tokens: 130,
            messages: [
              {
                role: 'system',
                content: `You are ${AUCTIONEER_NAME} at ${HOUSE_NAME} (1928). Lot #${snapshot.activeLot.lotNumber} (${snapshot.activeLot.title}), bid ${formatUsd(snapshot.metrics.currentBid)}, bankroll ${formatUsd(snapshot.metrics.bankroll)}. Speak in 2 concise plain-text sentences.`
              },
              { role: 'user', content: prompt }
            ]
          })
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        return data.choices?.[0]?.message?.content?.trim() || null;
      }
    };
  }

  if (anthropicKey) {
    return {
      name: 'claude-3-5-haiku',
      async generateReply({ prompt, snapshot, signal }) {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': anthropicKey,
            'anthropic-version': '2023-06-01'
          },
          signal,
          body: JSON.stringify({
            model: 'claude-3-5-haiku-20241022',
            max_tokens: 130,
            system: `You are ${AUCTIONEER_NAME} at ${HOUSE_NAME} (1928). Lot #${snapshot.activeLot.lotNumber}, bid ${formatUsd(snapshot.metrics.currentBid)}, bankroll ${formatUsd(snapshot.metrics.bankroll)}. Speak in 2 concise plain-text sentences.`,
            messages: [{ role: 'user', content: prompt }]
          })
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          content?: Array<{ text?: string }>;
        };
        return data.content?.[0]?.text?.trim() || null;
      }
    };
  }

  return null;
}

export class AuctionRelayEngine {
  private callbacks: EngineCallbacks;
  private tokenDelayMs: number;
  private llmAdapter: LlmAdapter | null;

  private sessionId = 'ah28-standby-001';
  private callSid = 'CA00000000000000000000000000001928';
  private callerMasked = '+1***1928';
  private status: 'idle' | 'live' | 'ended' = 'idle';
  private metrics: AuctionMetrics = createInitialMetrics();
  private revealedClues: string[] = [];
  private resolutions: LotResolution[] = [];
  private history: AuctionSample[] = [
    {
      turn: 0,
      lotNumber: 1,
      currentBid: 18_000,
      bankroll: 100_000,
      hammerTension: 25,
      provenanceScore: 52,
      event: 'ROSTRUM_STANDBY'
    }
  ];
  private transcript: TranscriptEntry[] = [];
  private dtmfHistory: string[] = [];
  private bargeInCount = 0;
  private consecutiveInterrupts = 0;
  private turnCount = 0;
  private wireSeq = 0;
  private ending: EndingId | null = null;
  private endingReason: string | null = null;
  private handoffPayload: AuctionHandoffPayload | null = null;
  private lastInterruptedUtterance: string | null = null;

  private activeSpeechAbort: AbortController | null = null;
  private activeSpeechText = '';

  constructor(callbacks: EngineCallbacks, options: EngineOptions = {}) {
    this.callbacks = callbacks;
    this.tokenDelayMs = options.tokenDelayMs ?? 18;
    this.llmAdapter = options.llmAdapter ?? null;
  }

  getSnapshot(): AuctionSnapshot {
    return {
      sessionId: this.sessionId,
      callSid: this.callSid,
      callerMasked: this.callerMasked,
      status: this.status,
      mood: deriveAuctioneerMood(this.metrics),
      metrics: { ...this.metrics },
      activeLot: getLotDefinition(this.metrics.currentLotNumber),
      revealedClues: [...this.revealedClues],
      resolutions: [...this.resolutions],
      history: [...this.history],
      dtmfHistory: [...this.dtmfHistory],
      bargeInCount: this.bargeInCount,
      turnCount: this.turnCount,
      ending: this.ending,
      endingReason: this.endingReason,
      handoffPayload: this.handoffPayload ? { ...this.handoffPayload } : null,
      lastInterruptedUtterance: this.lastInterruptedUtterance
    };
  }

  getTranscript(): TranscriptEntry[] {
    return [...this.transcript];
  }

  abortActiveSpeech(): void {
    if (this.activeSpeechAbort && !this.activeSpeechAbort.signal.aborted) {
      this.activeSpeechAbort.abort();
    }
  }

  private emitWire(direction: 'in' | 'out', payload: ConversationRelayInbound | ConversationRelayOutbound): void {
    const wireFrame: WireFrameLog = {
      id: uid('wire'),
      seq: ++this.wireSeq,
      direction,
      frameType: payload.type,
      payload,
      timestamp: nowTimeLabel()
    };
    this.callbacks.onOpsEvent?.({
      kind: 'wire',
      sessionId: this.sessionId,
      wireFrame
    });
  }

  private emitOutbound(frame: ConversationRelayOutbound): void {
    this.emitWire('out', frame);
    this.callbacks.onOutboundFrame(frame);
  }

  private pushTranscript(entry: Omit<TranscriptEntry, 'id' | 'timestamp'>): void {
    const full: TranscriptEntry = {
      id: uid('tr'),
      timestamp: nowTimeLabel(),
      ...entry,
      text: scrubString(entry.text)
    };
    this.transcript.push(full);
    this.callbacks.onOpsEvent?.({
      kind: 'transcript',
      sessionId: this.sessionId,
      transcriptEntry: full
    });
  }

  private emitSnapshot(): void {
    this.callbacks.onOpsEvent?.({
      kind: 'snapshot',
      sessionId: this.sessionId,
      snapshot: this.getSnapshot()
    });
  }

  private recordSample(event: string): void {
    this.history.push({
      turn: this.turnCount,
      lotNumber: this.metrics.currentLotNumber,
      currentBid: this.metrics.currentBid,
      bankroll: this.metrics.bankroll,
      hammerTension: this.metrics.hammerTension,
      provenanceScore: this.metrics.provenanceScore,
      event
    });
  }

  private async streamSpeech(
    text: string,
    opts: { interruptible?: boolean; preemptible?: boolean; actionTag?: string } = {}
  ): Promise<boolean> {
    this.abortActiveSpeech();

    const controller = new AbortController();
    this.activeSpeechAbort = controller;
    this.activeSpeechText = text;

    const words = text.split(/(\s+)/).filter((part) => part.length > 0);
    let emitted = '';

    for (let i = 0; i < words.length; i++) {
      if (controller.signal.aborted) {
        if (emitted.trim().length > 0) {
          this.pushTranscript({
            speaker: 'sterling',
            text: `${emitted.trim()} [GAVEL INTERRUPTED]`,
            interrupted: true,
            actionTag: opts.actionTag
          });
        }
        return false;
      }

      const token = words[i];
      const isLast = i === words.length - 1;
      emitted += token;

      this.emitOutbound({
        type: 'text',
        token,
        last: isLast,
        interruptible: opts.interruptible ?? true,
        preemptible: opts.preemptible ?? true
      });

      if (!isLast && this.tokenDelayMs > 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, this.tokenDelayMs);
          controller.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        });
      }
    }

    if (controller.signal.aborted) {
      return false;
    }

    this.pushTranscript({
      speaker: 'sterling',
      text,
      actionTag: opts.actionTag
    });
    if (this.activeSpeechAbort === controller) {
      this.activeSpeechAbort = null;
      this.activeSpeechText = '';
    }
    return true;
  }

  private advanceLotOrEnd(forcedEnding?: { ending: EndingId; reason: string }): boolean {
    if (forcedEnding) {
      this.ending = forcedEnding.ending;
      this.endingReason = forcedEnding.reason;
      this.status = 'ended';
      return true;
    }

    if (this.metrics.currentLotNumber < 3) {
      const nextLotNum = (this.metrics.currentLotNumber + 1) as 2 | 3;
      const nextLot = getLotDefinition(nextLotNum);

      // Check solvency entering next lot
      const authenticWonSoFar = this.resolutions.filter((r) => r.outcome === 'WON' && r.authentic).length;
      if (this.metrics.bankroll < nextLot.openingBid && authenticWonSoFar === 0) {
        this.ending = 'BANKROLL_EXHAUSTED';
        this.endingReason = `Remaining bankroll (${formatUsd(this.metrics.bankroll)}) cannot cover Lot #${nextLotNum} opening (${formatUsd(nextLot.openingBid)}) with zero lots secured.`;
        this.status = 'ended';
        return true;
      }

      this.metrics = {
        ...this.metrics,
        currentLotNumber: nextLotNum,
        currentBid: nextLot.openingBid,
        highBidder: 'opening',
        hammerTension: 25,
        hammerStage: 'OPENING',
        provenanceScore: 50,
        inspectionStep: 0,
        forgeryFlagged: false,
        rivalActive: true,
        rivalBluffExposed: false
      };
      this.revealedClues = [];
      return false;
    }

    const finalCheck = evaluatePortfolioEnding(this.metrics.bankroll, this.resolutions);
    this.ending = finalCheck.ending;
    this.endingReason = finalCheck.reason;
    this.status = 'ended';
    return true;
  }

  private async finalizeSession(ending: EndingId, reason: string, closingSpeech?: string): Promise<void> {
    this.ending = ending;
    this.endingReason = reason;
    this.status = 'ended';

    const authenticWins = this.resolutions.filter((r) => r.outcome === 'WON' && r.authentic);
    const forgeryAvoided = !this.resolutions.some((r) => !r.authentic && r.outcome === 'WON');
    const portfolioAppraisalValue = this.resolutions
      .filter((r) => r.outcome === 'WON')
      .reduce((sum, r) => sum + r.trueAppraisalValue, 0);

    const payload: AuctionHandoffPayload = {
      outcome: ending,
      house: HOUSE_NAME,
      auctioneer: AUCTIONEER_NAME,
      callSid: this.callSid,
      sessionId: this.sessionId,
      callerMasked: this.callerMasked,
      bankrollRemaining: this.metrics.bankroll,
      totalSpent: this.metrics.committedSpend,
      portfolioAppraisalValue,
      lotsWon: this.resolutions.filter((r) => r.outcome === 'WON').length,
      forgeryAvoided,
      resolutions: [...this.resolutions],
      dtmfSequence: [...this.dtmfHistory],
      turnCount: this.turnCount,
      bargeInCount: this.bargeInCount,
      summary: `${ENDING_DETAILS[ending].title}: ${reason} Authentic lots: ${authenticWins.length}.`,
      timestamp: new Date().toISOString()
    };

    this.handoffPayload = payload;
    this.emitSnapshot();

    if (closingSpeech) {
      await this.streamSpeech(closingSpeech, { interruptible: false, actionTag: ending });
    }

    this.callbacks.onOpsEvent?.({
      kind: 'handoff',
      sessionId: this.sessionId,
      handoff: payload
    });

    this.emitOutbound({
      type: 'end',
      handoffData: serializeHandoffData(payload)
    });
    this.emitSnapshot();
  }

  async handleInbound(frame: ConversationRelayInbound): Promise<void> {
    this.emitWire('in', frame);

    if (frame.type === 'setup') {
      this.sessionId = frame.sessionId || uid('ah28');
      this.callSid = frame.callSid || 'CA-LOCAL-1928';
      this.callerMasked = maskPhoneNumber(frame.from || '+15550191928');
      this.status = 'live';
      this.metrics = createInitialMetrics();
      this.revealedClues = [];
      this.resolutions = [];
      this.history = [
        {
          turn: 0,
          lotNumber: 1,
          currentBid: this.metrics.currentBid,
          bankroll: this.metrics.bankroll,
          hammerTension: this.metrics.hammerTension,
          provenanceScore: this.metrics.provenanceScore,
          event: 'AUCTION_CALL_OPENED'
        }
      ];
      this.transcript = [];
      this.dtmfHistory = [];
      this.bargeInCount = 0;
      this.consecutiveInterrupts = 0;
      this.turnCount = 0;
      this.ending = null;
      this.endingReason = null;
      this.handoffPayload = null;
      this.lastInterruptedUtterance = null;

      this.pushTranscript({
        speaker: 'system',
        text: `Telephone paddle Line 1 connected (${this.callerMasked}). Opening $100,000 estate credit line.`,
        actionTag: 'SETUP'
      });
      this.emitSnapshot();

      await this.streamSpeech(getWelcomeGreeting(), {
        interruptible: true,
        preemptible: true,
        actionTag: 'OPENING_ROSTRUM'
      });
      this.emitSnapshot();
      return;
    }

    if (frame.type === 'interrupt') {
      this.abortActiveSpeech();
      this.bargeInCount += 1;
      this.consecutiveInterrupts += 1;
      this.lastInterruptedUtterance =
        frame.utteranceUntilInterrupt || this.activeSpeechText || 'Julian Sterling mid-countdown';

      const reducedTension = Math.max(25, this.metrics.hammerTension - 20);
      this.metrics = {
        ...this.metrics,
        hammerTension: reducedTension,
        hammerStage: deriveHammerStage(reducedTension)
      };

      this.pushTranscript({
        speaker: 'system',
        text: `Barge-in interrupt after ${frame.durationUntilInterruptMs}ms: gavel halted at ${this.metrics.hammerStage}.`,
        interrupted: true,
        actionTag: 'BARGE_IN'
      });
      this.recordSample('GAVEL_BARGE_IN');
      this.emitSnapshot();
      return;
    }

    if (this.status === 'ended') {
      return;
    }

    if (frame.type === 'error') {
      this.pushTranscript({
        speaker: 'system',
        text: `Telephone relay error: ${frame.description}`,
        actionTag: 'ERROR'
      });
      this.emitSnapshot();
      return;
    }

    this.consecutiveInterrupts = 0;

    if (frame.type === 'dtmf') {
      this.turnCount += 1;
      this.dtmfHistory.push(frame.digit);
      this.pushTranscript({
        speaker: 'bidder',
        text: `Paddle DTMF ${frame.digit}`,
        dtmf: frame.digit,
        actionTag: `DTMF_${frame.digit}`
      });

      const activeLot = getLotDefinition(this.metrics.currentLotNumber);
      const result = applyDtmfPaddle(frame.digit, this.metrics, activeLot);
      this.metrics = result.metrics;
      if (result.revealedClue && !this.revealedClues.includes(result.revealedClue)) {
        this.revealedClues.push(result.revealedClue);
      }
      if (result.resolvedLot) {
        this.resolutions.push(result.resolvedLot);
      }
      this.recordSample(result.actionTag);

      if (result.advanceToNextLot) {
        const ended = this.advanceLotOrEnd(result.forcedEnding);
        this.emitSnapshot();
        if (ended && this.ending && this.endingReason) {
          await this.finalizeSession(this.ending, this.endingReason, result.reply);
          return;
        }
        const nextLot = getLotDefinition(this.metrics.currentLotNumber);
        const transitionSpeech = `${result.reply} Advancing to Lot ${nextLot.lotNumber}: ${nextLot.title}, opening at ${formatUsd(nextLot.openingBid)}.`;
        await this.streamSpeech(transitionSpeech, { actionTag: result.actionTag });
        this.emitSnapshot();
        return;
      }

      this.emitSnapshot();
      await this.streamSpeech(result.reply, { actionTag: result.actionTag });
      this.emitSnapshot();
      return;
    }

    if (frame.type === 'prompt') {
      const promptText = frame.voicePrompt.trim();
      if (!promptText) return;

      this.turnCount += 1;
      this.pushTranscript({
        speaker: 'bidder',
        text: promptText,
        actionTag: 'VOICE_PROMPT'
      });

      const activeLot = getLotDefinition(this.metrics.currentLotNumber);
      const result = evaluateVoiceTurn(promptText, this.metrics, activeLot);
      this.metrics = result.metrics;
      if (result.revealedClue && !this.revealedClues.includes(result.revealedClue)) {
        this.revealedClues.push(result.revealedClue);
      }
      if (result.resolvedLot) {
        this.resolutions.push(result.resolvedLot);
      }
      this.recordSample(result.actionTag);

      if (result.advanceToNextLot) {
        const ended = this.advanceLotOrEnd(result.forcedEnding);
        this.emitSnapshot();
        if (ended && this.ending && this.endingReason) {
          await this.finalizeSession(this.ending, this.endingReason, result.reply);
          return;
        }
        const nextLot = getLotDefinition(this.metrics.currentLotNumber);
        const transitionSpeech = `${result.reply} Next on the rostrum, Lot ${nextLot.lotNumber}: ${nextLot.title}, opening at ${formatUsd(nextLot.openingBid)}.`;
        await this.streamSpeech(transitionSpeech, { actionTag: result.actionTag });
        this.emitSnapshot();
        return;
      }

      this.emitSnapshot();

      let spokenReply = result.reply;
      if (this.llmAdapter) {
        const llmAbort = new AbortController();
        const prevAbort = this.activeSpeechAbort;
        this.activeSpeechAbort = llmAbort;
        try {
          const llmText = await this.llmAdapter.generateReply({
            prompt: promptText,
            snapshot: this.getSnapshot(),
            recentTranscript: this.transcript.slice(-6),
            signal: llmAbort.signal
          });
          if (llmText && !llmAbort.signal.aborted) {
            spokenReply = llmText;
          }
        } catch {
          // Deterministic auction reply stays intact on timeout/abort/network fallback
        } finally {
          if (this.activeSpeechAbort === llmAbort) {
            this.activeSpeechAbort = prevAbort;
          }
        }
      }

      await this.streamSpeech(spokenReply, { actionTag: result.actionTag });
      this.emitSnapshot();
    }
  }

  /**
   * Advances hammer countdown tension on idle rostrum ticks if needed.
   */
  async advanceHammerCountdown(): Promise<void> {
    if (this.status !== 'live') return;
    const lot = getLotDefinition(this.metrics.currentLotNumber);
    const nextTension = Math.min(100, this.metrics.hammerTension + 25);
    this.metrics = {
      ...this.metrics,
      hammerTension: nextTension,
      hammerStage: deriveHammerStage(nextTension)
    };
    this.recordSample(`COUNTDOWN_${this.metrics.hammerStage}`);

    if (nextTension >= 100) {
      const closed = closeCurrentLot(this.metrics, lot);
      this.metrics = {
        ...this.metrics,
        bankroll: closed.nextBankroll,
        committedSpend: closed.nextSpend
      };
      this.resolutions.push(closed.resolution);
      const ended = this.advanceLotOrEnd(closed.forcedEnding);
      const summaryLine =
        closed.resolution.outcome === 'WON'
          ? `Hammer down! Sold to Line 1 for ${formatUsd(closed.resolution.finalBid)}.`
          : `Hammer down! ${lot.rivalSyndicate} takes Lot ${lot.lotNumber} at ${formatUsd(closed.resolution.finalBid)}.`;
      this.emitSnapshot();
      if (ended && this.ending && this.endingReason) {
        await this.finalizeSession(this.ending, this.endingReason, summaryLine);
        return;
      }
      const nextLot = getLotDefinition(this.metrics.currentLotNumber);
      await this.streamSpeech(
        `${summaryLine} Opening Lot ${nextLot.lotNumber}: ${nextLot.title} at ${formatUsd(nextLot.openingBid)}.`,
        { actionTag: 'HAMMER_FALL' }
      );
      this.emitSnapshot();
      return;
    }

    const callout =
      this.metrics.hammerStage === 'GOING_TWICE'
        ? `Going twice on Lot ${lot.lotNumber} at ${formatUsd(this.metrics.currentBid)}! Any further bid on Line 1?`
        : `Going once on Lot ${lot.lotNumber} at ${formatUsd(this.metrics.currentBid)}.`;
    this.emitSnapshot();
    await this.streamSpeech(callout, { actionTag: this.metrics.hammerStage });
    this.emitSnapshot();
  }
}
