import { describe, expect, it } from 'vitest';
import {
  ESTATE_LOTS,
  INITIAL_BANKROLL,
  applyDtmfPaddle,
  createInitialMetrics,
  deriveAuctioneerMood,
  deriveHammerStage,
  evaluateVoiceTurn,
  formatUsd,
  getLotDefinition,
  parseBidAmountFromSpeech
} from '../shared/auctionCatalog.ts';

describe('Auction Physics, Solvency & Appraisal Logic', () => {
  it('initializes with $100,000 bankroll and Lot #1 at opening bid', () => {
    const metrics = createInitialMetrics();
    const lot1 = getLotDefinition(1);
    expect(metrics.bankroll).toBe(INITIAL_BANKROLL);
    expect(metrics.currentLotNumber).toBe(1);
    expect(metrics.currentBid).toBe(lot1.openingBid);
    expect(metrics.hammerStage).toBe('OPENING');
    expect(metrics.forgeryFlagged).toBe(false);
  });

  it('maps hammer tension thresholds cleanly across all 5 stages', () => {
    expect(deriveHammerStage(20)).toBe('OPENING');
    expect(deriveHammerStage(35)).toBe('COMPETING');
    expect(deriveHammerStage(55)).toBe('GOING_ONCE');
    expect(deriveHammerStage(80)).toBe('GOING_TWICE');
    expect(deriveHammerStage(100)).toBe('HAMMER_DOWN');
  });

  it('derives Julian Sterling rostrum mood from tension, forgery flags, and lead', () => {
    const base = createInitialMetrics();
    expect(deriveAuctioneerMood(base)).toBe('composed');
    expect(deriveAuctioneerMood({ ...base, highBidder: 'rival' })).toBe('pressing');
    expect(deriveAuctioneerMood({ ...base, forgeryFlagged: true })).toBe('skeptical');
    expect(deriveAuctioneerMood({ ...base, hammerTension: 80 })).toBe('closing');
  });

  it('formats USD amounts without decimals using US locale grouping', () => {
    expect(formatUsd(100_000)).toBe('$100,000');
    expect(formatUsd(18_500.4)).toBe('$18,500');
    expect(formatUsd(-50)).toBe('$0');
  });

  it('parses absolute dollar bids, k-suffix bids, and relative increments', () => {
    expect(parseBidAmountFromSpeech('Line 1 bids $32,000', 18_000, 18_000)).toBe(32_000);
    expect(parseBidAmountFromSpeech('Offer 34k', 18_000, 18_000)).toBe(34_000);
    expect(parseBidAmountFromSpeech('Plus 5000 on Line 1', 20_000, 18_000)).toBe(25_000);
    expect(parseBidAmountFromSpeech('Jump bid now', 20_000, 18_000)).toBe(25_000);
    expect(parseBidAmountFromSpeech('I bid', 20_000, 18_000)).toBe(21_000);
    expect(parseBidAmountFromSpeech('What is the provenance?', 20_000, 18_000)).toBeNull();
  });

  it('rejects voice bids exceeding remaining bankroll solvency', () => {
    const metrics = { ...createInitialMetrics(), bankroll: 25_000 };
    const lot1 = getLotDefinition(1);
    const turn = evaluateVoiceTurn('Line 1 bids $35,000', metrics, lot1);
    expect(turn.actionTag).toBe('SOLVENCY_REJECTED');
    expect(turn.metrics.currentBid).toBe(lot1.openingBid);
    expect(turn.metrics.bankroll).toBe(25_000);
  });

  it('rejects DTMF +$5,000 jump bid when target exceeds remaining bankroll', () => {
    const lot1 = getLotDefinition(1);
    const metrics = { ...createInitialMetrics(), bankroll: 20_000, currentBid: 18_000 };
    const res = applyDtmfPaddle('2', metrics, lot1);
    expect(res.actionTag).toBe('DTMF_2_SOLVENCY_CAP');
    expect(res.metrics.currentBid).toBe(18_000);
  });

  it('enforces minimum valid increment above rival bid', () => {
    const lot1 = getLotDefinition(1);
    const metrics = { ...createInitialMetrics(), currentBid: 26_000, highBidder: 'rival' as const };
    const res = evaluateVoiceTurn('Bid $24,000', metrics, lot1);
    expect(res.metrics.currentBid).toBeGreaterThanOrEqual(27_000);
  });

  it('has Pendelton counter below Lot #1 ceiling and fold at ceiling', () => {
    const lot1 = getLotDefinition(1);
    const initial = createInitialMetrics();
    const lowTurn = evaluateVoiceTurn('Bid $24,000', initial, lot1);
    expect(lowTurn.metrics.highBidder).toBe('rival');
    expect(lowTurn.metrics.currentBid).toBeGreaterThan(24_000);
    expect(lowTurn.metrics.currentBid).toBeLessThanOrEqual(lot1.rivalCeiling);

    const highTurn = evaluateVoiceTurn('Bid $32,000', initial, lot1);
    expect(highTurn.metrics.highBidder).toBe('caller');
    expect(highTurn.metrics.rivalActive).toBe(false);
  });

  it('has Nadia Kirov compete fiercely on Lot #3 up to $45,000', () => {
    const lot3 = getLotDefinition(3);
    const m3 = {
      ...createInitialMetrics(),
      currentLotNumber: 3 as const,
      currentBid: lot3.openingBid
    };
    const midTurn = evaluateVoiceTurn('Bid $38,000', m3, lot3);
    expect(midTurn.metrics.highBidder).toBe('rival');
    expect(midTurn.metrics.currentBid).toBeLessThanOrEqual(lot3.rivalCeiling);

    const winTurn = evaluateVoiceTurn('Bid $46,000', m3, lot3);
    expect(winTurn.metrics.highBidder).toBe('caller');
    expect(winTurn.metrics.rivalActive).toBe(false);
  });

  it('increases provenance score across 3 inspection steps on authentic Lot #1', () => {
    const lot1 = getLotDefinition(1);
    let m = createInitialMetrics();
    const s1 = evaluateVoiceTurn('Check UV blacklight', m, lot1);
    expect(s1.metrics.inspectionStep).toBe(1);
    expect(s1.metrics.provenanceScore).toBeGreaterThan(52);
    expect(s1.metrics.forgeryFlagged).toBe(false);
    m = s1.metrics;

    const s2 = evaluateVoiceTurn('Inspect brushstrokes with loupe', m, lot1);
    expect(s2.metrics.inspectionStep).toBe(2);
    expect(s2.metrics.provenanceScore).toBeGreaterThan(s1.metrics.provenanceScore);
    m = s2.metrics;

    const s3 = evaluateVoiceTurn('Verify exhibition docket registry', m, lot1);
    expect(s3.metrics.inspectionStep).toBe(3);
    expect(s3.metrics.provenanceScore).toBeGreaterThanOrEqual(90);
    expect(s3.metrics.forgeryFlagged).toBe(false);
  });

  it('flags Lot #2 as a forgery and drops provenance confidence on UV/loupe/registry inspection', () => {
    const lot2 = getLotDefinition(2);
    const m2 = { ...createInitialMetrics(), currentLotNumber: 2 as const, currentBid: lot2.openingBid };
    const s1 = evaluateVoiceTurn('Inspect UV blacklight', m2, lot2);
    expect(s1.metrics.forgeryFlagged).toBe(true);
    expect(s1.metrics.provenanceScore).toBeLessThan(45);
    expect(s1.revealedClue).toContain('FORGERY ALERT');

    const s2 = applyDtmfPaddle('3', s1.metrics, lot2);
    expect(s2.metrics.inspectionStep).toBe(2);
    expect(s2.metrics.provenanceScore).toBeLessThan(s1.metrics.provenanceScore);
  });

  it('causes Baroness Von Hapsburg to fold on Lot #2 when her syndicate bluff is exposed', () => {
    const lot2 = getLotDefinition(2);
    const m2 = { ...createInitialMetrics(), currentLotNumber: 2 as const, currentBid: lot2.openingBid };
    const challenge = evaluateVoiceTurn('Call the baroness bluff', m2, lot2);
    expect(challenge.actionTag).toBe('CHALLENGE_SYNDICATE');
    expect(challenge.metrics.rivalBluffExposed).toBe(true);
    expect(challenge.reply.toLowerCase()).toContain('war');

    const bidAfter = evaluateVoiceTurn('Bid $24,000', challenge.metrics, lot2);
    expect(bidAfter.metrics.rivalActive).toBe(false);
  });

  it('prevents closing hammer when rival currently holds high bid', () => {
    const lot1 = getLotDefinition(1);
    const m = { ...createInitialMetrics(), highBidder: 'rival' as const, currentBid: 25_000 };
    const res = evaluateVoiceTurn('Knock it down now', m, lot1);
    expect(res.actionTag).toBe('HOLD_NOT_LEADING');
    expect(res.advanceToNextLot).toBe(false);
  });

  it('contains exactly 3 distinct estate lots with Lot #2 marked non-authentic', () => {
    expect(ESTATE_LOTS).toHaveLength(3);
    expect(ESTATE_LOTS[0].authentic).toBe(true);
    expect(ESTATE_LOTS[1].authentic).toBe(false);
    expect(ESTATE_LOTS[2].authentic).toBe(true);
  });

  it('parses thousand-word bids and rejects zero or non-bid commentary', () => {
    expect(parseBidAmountFromSpeech('Offer 29 thousand', 18_000, 18_000)).toBe(29_000);
    expect(parseBidAmountFromSpeech('Make it $48,000', 26_000, 26_000)).toBe(48_000);
    expect(parseBidAmountFromSpeech('Hello Julian, good evening', 18_000, 18_000)).toBeNull();
  });

  it('caps inspection steps at 3 and preserves forgeryFlagged across repeated scans', () => {
    const lot2 = getLotDefinition(2);
    let m = { ...createInitialMetrics(), currentLotNumber: 2 as 1 | 2 | 3, currentBid: lot2.openingBid };
    for (let i = 0; i < 4; i++) {
      m = applyDtmfPaddle('3', m, lot2).metrics;
    }
    expect(m.inspectionStep).toBe(3);
    expect(m.forgeryFlagged).toBe(true);
    expect(m.provenanceScore).toBeLessThanOrEqual(20);
  });

  it('declines DTMF 1 (+$1k) when remaining bankroll cannot cover increment', () => {
    const lot1 = getLotDefinition(1);
    const m = { ...createInitialMetrics(), bankroll: 18_500, currentBid: 18_000, highBidder: 'rival' as const };
    const res = applyDtmfPaddle('1', m, lot1);
    expect(res.actionTag).toBe('DTMF_1_SOLVENCY_CAP');
    expect(res.metrics.currentBid).toBe(18_000);
  });
});
