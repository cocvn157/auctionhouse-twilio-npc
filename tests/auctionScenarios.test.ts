import { describe, expect, it } from 'vitest';
import { AuctionRelayEngine } from '../shared/auctionEngine.ts';
import type { ConversationRelayOutbound } from '../shared/protocol.ts';

async function openLine(engine: AuctionRelayEngine, sessionId = 'ah28-test'): Promise<void> {
  await engine.handleInbound({
    type: 'setup',
    sessionId,
    callSid: 'CA1234567890abcdef1234567890abcdef',
    from: '+15550191928',
    to: '+15550101928',
    direction: 'inbound',
    callerName: 'Line 1 Bidder'
  });
}

describe('AuctionHouse 1928 End-to-End Scenarios & Endings', () => {
  it('completes MASTER_COLLECTION when winning authentic Lots #1 & #3 and passing forged Lot #2', async () => {
    const frames: ConversationRelayOutbound[] = [];
    const engine = new AuctionRelayEngine(
      { onOutboundFrame: (f) => frames.push(f) },
      { tokenDelayMs: 0 }
    );

    await openLine(engine, 'ah28-master');
    await engine.handleInbound({ type: 'dtmf', digit: '3' });
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $32,000' });
    expect(engine.getSnapshot().metrics.highBidder).toBe('caller');

    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Confirm and knock it down' });
    expect(engine.getSnapshot().metrics.currentLotNumber).toBe(2);
    expect(engine.getSnapshot().metrics.bankroll).toBe(68_000);

    // Inspect Lot #2 -> detects forgery -> withdraw with DTMF 9
    await engine.handleInbound({ type: 'dtmf', digit: '3' });
    expect(engine.getSnapshot().metrics.forgeryFlagged).toBe(true);
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    expect(engine.getSnapshot().metrics.currentLotNumber).toBe(3);

    // Win Lot #3 above Nadia Kirov's ceiling
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $46,000' });
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Knock down hammer' });

    const snap = engine.getSnapshot();
    expect(snap.status).toBe('ended');
    expect(snap.ending).toBe('MASTER_COLLECTION');
    expect(snap.metrics.bankroll).toBe(22_000);
    expect(snap.handoffPayload?.forgeryAvoided).toBe(true);
    expect(snap.handoffPayload?.lotsWon).toBe(2);
    expect(frames.some((f) => f.type === 'end')).toBe(true);
  });

  it('triggers FORGERY_TRAP immediately if caller wins Lot #2 at hammer down', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-forgery');

    // Pass Lot #1
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    expect(engine.getSnapshot().metrics.currentLotNumber).toBe(2);

    // Blindly outbid Baroness on Lot #2 and knock it down
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $37,000' });
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Confirm hammer' });

    const snap = engine.getSnapshot();
    expect(snap.status).toBe('ended');
    expect(snap.ending).toBe('FORGERY_TRAP');
    expect(snap.handoffPayload?.forgeryAvoided).toBe(false);
  });

  it('triggers BANKROLL_EXHAUSTED when caller overpays $85,000 on Lot #1 and cannot open Lot #3', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-broke');

    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $85,000' });
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Confirm hammer' });
    expect(engine.getSnapshot().metrics.bankroll).toBe(15_000);

    // Pass Lot #2 and Lot #3 (cannot afford Lot #3 opening of $26,000)
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    await engine.handleInbound({ type: 'dtmf', digit: '9' });

    const snap = engine.getSnapshot();
    expect(snap.status).toBe('ended');
    expect(snap.ending).toBe('BANKROLL_EXHAUSTED');
  });

  it('triggers BANKROLL_EXHAUSTED when caller withdraws from all 3 lots', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-all-pass');

    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    await engine.handleInbound({ type: 'dtmf', digit: '9' });

    const snap = engine.getSnapshot();
    expect(snap.status).toBe('ended');
    expect(snap.ending).toBe('BANKROLL_EXHAUSTED');
    expect(snap.handoffPayload?.lotsWon).toBe(0);
  });

  it('supports DTMF 1 (+$1k), DTMF 2 (+$5k jump), DTMF 3 (appraisal), and unmapped digits', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-dtmf');

    await engine.handleInbound({ type: 'dtmf', digit: '1' });
    expect(engine.getSnapshot().metrics.currentBid).toBeGreaterThan(18_000);

    const beforeJump = engine.getSnapshot().metrics.currentBid;
    await engine.handleInbound({ type: 'dtmf', digit: '2' });
    expect(engine.getSnapshot().metrics.currentBid).toBeGreaterThanOrEqual(beforeJump + 5_000);

    await engine.handleInbound({ type: 'dtmf', digit: '3' });
    expect(engine.getSnapshot().revealedClues).toHaveLength(1);

    await engine.handleInbound({ type: 'dtmf', digit: '7' });
    expect(engine.getSnapshot().dtmfHistory).toEqual(['1', '2', '3', '7']);
  });

  it('advances hammer countdown through GOING_ONCE, GOING_TWICE, and HAMMER_DOWN', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-countdown');

    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $32,000' });
    // After $32k bid on Lot #1, rival folds and tension is 80 (GOING_TWICE)
    expect(engine.getSnapshot().metrics.hammerStage).toBe('GOING_TWICE');

    await engine.advanceHammerCountdown();
    expect(engine.getSnapshot().metrics.currentLotNumber).toBe(2);
    expect(engine.getSnapshot().resolutions[0].outcome).toBe('WON');
  });

  it('tracks auction sample history across turns and barge-ins', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-history');
    await engine.handleInbound({ type: 'dtmf', digit: '3' });
    await engine.handleInbound({
      type: 'interrupt',
      utteranceUntilInterrupt: 'Going once',
      durationUntilInterruptMs: 310
    });
    const snap = engine.getSnapshot();
    expect(snap.history.length).toBeGreaterThanOrEqual(3);
    expect(snap.history.some((h) => h.event === 'GAVEL_BARGE_IN')).toBe(true);
  });

  it('allows winning Lot #3 alone for MASTER_COLLECTION when Lot #1 and #2 are passed', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-lot3-only');
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $46,000' });
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Confirm hammer' });

    const snap = engine.getSnapshot();
    expect(snap.status).toBe('ended');
    expect(snap.ending).toBe('MASTER_COLLECTION');
    expect(snap.metrics.bankroll).toBe(54_000);
  });

  it('records error inbound events in transcript without crashing live call', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-err');
    await engine.handleInbound({ type: 'error', description: 'Deepgram interim timeout' });
    const tr = engine.getTranscript();
    expect(tr.some((t) => t.actionTag === 'ERROR' && t.text.includes('Deepgram'))).toBe(true);
    expect(engine.getSnapshot().status).toBe('live');
  });

  it('ignores prompts after session has already ended', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-postend');
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    await engine.handleInbound({ type: 'dtmf', digit: '9' });
    const turnsAtEnd = engine.getSnapshot().turnCount;
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Bid $30,000' });
    expect(engine.getSnapshot().turnCount).toBe(turnsAtEnd);
  });

  it('resets state cleanly when a new setup frame arrives on the same engine', async () => {
    const engine = new AuctionRelayEngine({ onOutboundFrame: () => {} }, { tokenDelayMs: 0 });
    await openLine(engine, 'ah28-first');
    await engine.handleInbound({ type: 'dtmf', digit: '3' });
    await openLine(engine, 'ah28-second');
    const snap = engine.getSnapshot();
    expect(snap.sessionId).toBe('ah28-second');
    expect(snap.turnCount).toBe(0);
    expect(snap.revealedClues).toHaveLength(0);
    expect(snap.metrics.bankroll).toBe(100_000);
  });

  it('falls back to deterministic reply if LLM adapter throws an error', async () => {
    const engine = new AuctionRelayEngine(
      { onOutboundFrame: () => {} },
      {
        tokenDelayMs: 0,
        llmAdapter: {
          name: 'failing-mock',
          generateReply: async () => {
            throw new Error('Upstream timeout');
          }
        }
      }
    );
    await openLine(engine, 'ah28-llm-fallback');
    await engine.handleInbound({ type: 'prompt', voicePrompt: 'Status please' });
    const last = engine.getTranscript().at(-1);
    expect(last?.speaker).toBe('sterling');
    expect(last?.text).toContain('Lot 1');
  });
});
