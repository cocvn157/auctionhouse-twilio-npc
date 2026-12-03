import type {
  AuctionMetrics,
  AuctioneerMood,
  EndingId,
  HammerStage,
  LotDefinition,
  LotResolution
} from './protocol.ts';

export const HOUSE_NAME = 'Sterling & Vance Auction Hall';
export const AUCTIONEER_NAME = 'Julian Sterling';
export const ERA_LABEL = 'New York, 1928';
export const INITIAL_BANKROLL = 100_000;

export const ESTATE_LOTS: readonly LotDefinition[] = [
  {
    lotNumber: 1,
    code: 'LOT-1928-A',
    title: 'Nocturne in Obsidian & Brass',
    year: '1919',
    medium: 'Oil on Belgian linen, attributed to Henri Valmont',
    openingBid: 18_000,
    reservePrice: 24_000,
    rivalSyndicate: 'Beacon Hill Syndicate (Arthur Pendelton)',
    rivalCeiling: 31_000,
    authentic: true,
    trueAppraisalValue: 44_000,
    uvClue:
      'UV lamp confirms aged natural resin varnish over 1919 cobalt-green underpainting with zero optical brighteners.',
    loupeClue:
      '10x loupe shows zinc-white impasto ridges matching Valmont Paris palette-knife work; no post-1922 titanium white.',
    registryClue:
      'Wax-sealed verso stamp matches Galerie Bernheim-Jeune 1921 exhibition docket #412.'
  },
  {
    lotNumber: 2,
    code: 'LOT-1928-B',
    title: 'Vandermeer Emerald Automaton',
    year: '1894 (Disputed)',
    medium: 'Gilded vermeil clockwork & carved tourmaline',
    openingBid: 22_000,
    reservePrice: 28_000,
    rivalSyndicate: 'Vienna Trust (Baroness Von Hapsburg)',
    rivalCeiling: 36_000,
    authentic: false,
    trueAppraisalValue: 2_500,
    uvClue:
      'FORGERY ALERT: UV blacklight reveals synthetic 1925 resin repair adhesive along the emerald bezel and electroplated seams.',
    loupeClue:
      'FORGERY ALERT: 10x loupe shows Geneva 1894 hallmark struck over machine-milled 1924 metric screw threads.',
    registryClue:
      'FORGERY ALERT: Absent from the 1902 Geneva Horological Guild ledger; provenance slip carries a 1926 watermark.'
  },
  {
    lotNumber: 3,
    code: 'LOT-1928-C',
    title: 'Astronomicus First Folio & Brass Astrolabe',
    year: '1687',
    medium: 'Antwerp copperplate folio with signed brass mariner astrolabe',
    openingBid: 26_000,
    reservePrice: 32_000,
    rivalSyndicate: 'Galerie du Nord (Nadia Kirov)',
    rivalCeiling: 45_000,
    authentic: true,
    trueAppraisalValue: 68_000,
    uvClue:
      'UV scan shows authentic 17th-century iron-gall ink oxidation on laid rag paper with zero modern bleaching.',
    loupeClue:
      '10x loupe confirms genuine Antwerp burin plate indentation and hand-engraved degree ticks on the astrolabe limb.',
    registryClue:
      'Provenance chain verified against the 1711 Leyden Observatory estate inventory and Antwerp Guild colophon.'
  }
] as const;

export const ENDING_DETAILS: Record<
  EndingId,
  { title: string; subtitle: string; summary: string }
> = {
  MASTER_COLLECTION: {
    title: 'Master Collection Acquired',
    subtitle: 'Estate ledger settled with verified provenance and solvent reserve',
    summary:
      'You outmaneuvered rival floor syndicates, avoided the 1926 workshop forgery, and secured authentic museum-grade lots inside your $100,000 credit line.'
  },
  FORGERY_TRAP: {
    title: 'Forgery Trap Triggered',
    subtitle: 'Hammer fell on the forged Vandermeer Automaton',
    summary:
      'The Vienna Trust baited Line 1 into buying Lot #2—a 1926 workshop counterfeit worth $2,500 in scrap—voiding estate curatorial standing.'
  },
  BANKROLL_EXHAUSTED: {
    title: 'Bankroll Exhausted',
    subtitle: 'Line 1 credit line depleted without a sustainable collection',
    summary:
      'Remaining credit cannot cover reserve openings or ended with zero authentic estate acquisitions in the settlement ledger.'
  }
};

export function getWelcomeGreeting(): string {
  return 'Sterling and Vance Auction Hall, New York, 1928. Julian Sterling at the rostrum. Line 1 telephone paddle is live with a one hundred thousand dollar credit line. Lot one, Nocturne in Obsidian and Brass, opens at eighteen thousand dollars. Place a bid, inspect provenance, or interrupt the gavel at any time.';
}

export function getLotDefinition(lotNumber: 1 | 2 | 3): LotDefinition {
  return ESTATE_LOTS[lotNumber - 1];
}

export function createInitialMetrics(): AuctionMetrics {
  const first = ESTATE_LOTS[0];
  return {
    bankroll: INITIAL_BANKROLL,
    initialBankroll: INITIAL_BANKROLL,
    committedSpend: 0,
    currentLotNumber: 1,
    currentBid: first.openingBid,
    highBidder: 'opening',
    hammerTension: 25,
    hammerStage: 'OPENING',
    provenanceScore: 52,
    inspectionStep: 0,
    forgeryFlagged: false,
    rivalActive: true,
    rivalBluffExposed: false
  };
}

export function deriveHammerStage(tension: number): HammerStage {
  if (tension >= 100) return 'HAMMER_DOWN';
  if (tension >= 75) return 'GOING_TWICE';
  if (tension >= 50) return 'GOING_ONCE';
  if (tension >= 30) return 'COMPETING';
  return 'OPENING';
}

export function deriveAuctioneerMood(metrics: AuctionMetrics): AuctioneerMood {
  if (metrics.hammerTension >= 75) return 'closing';
  if (metrics.forgeryFlagged || metrics.rivalBluffExposed) return 'skeptical';
  if (metrics.hammerTension >= 45 || metrics.highBidder === 'rival') return 'pressing';
  return 'composed';
}

export function formatUsd(amount: number): string {
  return `$${Math.max(0, Math.round(amount)).toLocaleString('en-US')}`;
}

export function parseBidAmountFromSpeech(
  text: string,
  currentBid: number,
  openingBid: number
): number | null {
  const normalized = text.toLowerCase().replace(/,/g, '');

  const jumpMatch = normalized.match(/\b(?:plus|raise|up|add|increase|jump)\s*(?:by\s*)?\$?\s*(\d+(?:\.\d+)?)\s*(k|thousand)?\b/);
  if (jumpMatch) {
    const raw = Number(jumpMatch[1]);
    if (Number.isFinite(raw) && raw > 0) {
      const delta = jumpMatch[2] || raw < 500 ? raw * 1000 : raw;
      return currentBid + Math.round(delta);
    }
  }

  const absoluteMatch = normalized.match(/(?:bid|offer|at|to|make it|put)\s*\$?\s*(\d+(?:\.\d+)?)\s*(k|thousand)?\b/);
  if (absoluteMatch) {
    const raw = Number(absoluteMatch[1]);
    if (Number.isFinite(raw) && raw > 0) {
      const value = absoluteMatch[2] || raw < 500 ? raw * 1000 : raw;
      return Math.round(value);
    }
  }

  const standaloneDollar = normalized.match(/\$\s*(\d+(?:\.\d+)?)\s*(k|thousand)?\b/);
  if (standaloneDollar) {
    const raw = Number(standaloneDollar[1]);
    if (Number.isFinite(raw) && raw > 0) {
      const value = standaloneDollar[2] || raw < 500 ? raw * 1000 : raw;
      return Math.round(value);
    }
  }

  if (/\bjump\s*bid\b/.test(normalized)) {
    return currentBid + 5_000;
  }
  if (/\b(?:bid|paddle|match|take it|i'm in|im in|raise)\b/.test(normalized)) {
    return Math.max(openingBid, currentBid + 1_000);
  }
  return null;
}

export interface TurnEvaluation {
  metrics: AuctionMetrics;
  reply: string;
  actionTag: string;
  revealedClue?: string;
  resolvedLot?: LotResolution;
  advanceToNextLot: boolean;
  forcedEnding?: { ending: EndingId; reason: string };
}

function inspectNextClue(
  metrics: AuctionMetrics,
  lot: LotDefinition
): { metrics: AuctionMetrics; clue: string; label: string } {
  const nextStep = Math.min(3, metrics.inspectionStep + 1);
  let clue = lot.uvClue;
  let label = 'UV Blacklight';
  if (nextStep === 2) {
    clue = lot.loupeClue;
    label = '10x Loupe';
  } else if (nextStep >= 3) {
    clue = lot.registryClue;
    label = 'Archive Registry';
  }

  const nextProvenance = lot.authentic
    ? Math.min(96, 56 + nextStep * 13)
    : Math.max(14, 48 - nextStep * 12);

  const nextMetrics: AuctionMetrics = {
    ...metrics,
    inspectionStep: nextStep,
    provenanceScore: nextProvenance,
    forgeryFlagged: !lot.authentic || metrics.forgeryFlagged,
    hammerTension: Math.max(20, metrics.hammerTension - 10),
    hammerStage: deriveHammerStage(Math.max(20, metrics.hammerTension - 10))
  };

  return { metrics: nextMetrics, clue, label };
}

function resolveRivalCounter(
  metrics: AuctionMetrics,
  lot: LotDefinition,
  callerBid: number,
  wasJumpBid: boolean
): {
  nextBid: number;
  highBidder: 'caller' | 'rival';
  rivalActive: boolean;
  tension: number;
  note: string;
} {
  // Effective rival ceiling shrinks if caller exposed bluff or threw a $5k+ jump bid
  const bluffPenalty = metrics.rivalBluffExposed ? (lot.authentic ? 3_000 : 14_000) : 0;
  const jumpPressure = wasJumpBid ? 2_000 : 0;
  const effectiveCeiling = Math.max(
    lot.openingBid,
    lot.rivalCeiling - bluffPenalty - jumpPressure
  );

  // If caller bid at or above effective rival ceiling and reserve, rival folds
  if (callerBid >= effectiveCeiling && callerBid >= lot.reservePrice) {
    return {
      nextBid: callerBid,
      highBidder: 'caller',
      rivalActive: false,
      tension: 80,
      note: `${lot.rivalSyndicate} lowers their paddle. Line 1 holds the hammer at ${formatUsd(callerBid)}. Going twice—say knock it down or confirm to close.`
    };
  }

  // If caller bid is still below rival ceiling, rival counters unless bluff exposed on forged lot
  if (!lot.authentic && metrics.rivalBluffExposed) {
    return {
      nextBid: callerBid,
      highBidder: 'caller',
      rivalActive: false,
      tension: 75,
      note: `Baroness Von Hapsburg hesitates after your challenge and yields at ${formatUsd(callerBid)}. Caution: provenance flags remain unresolved.`
    };
  }

  const counterIncrement = wasJumpBid ? 1_000 : 2_000;
  const rivalBid = Math.min(effectiveCeiling, callerBid + counterIncrement);
  if (rivalBid <= callerBid || rivalBid > effectiveCeiling) {
    return {
      nextBid: callerBid,
      highBidder: 'caller',
      rivalActive: false,
      tension: 80,
      note: `${lot.rivalSyndicate} steps back. Line 1 leads at ${formatUsd(callerBid)}. Going once, going twice.`
    };
  }

  return {
    nextBid: rivalBid,
    highBidder: 'rival',
    rivalActive: true,
    tension: Math.min(85, metrics.hammerTension + 20),
    note: `${lot.rivalSyndicate} raises from the floor to ${formatUsd(rivalBid)}. Going once to the floor—top it or inspect.`
  };
}

export function closeCurrentLot(
  metrics: AuctionMetrics,
  lot: LotDefinition,
  outcomeOverride?: 'PASSED' | 'WON'
): {
  resolution: LotResolution;
  nextBankroll: number;
  nextSpend: number;
  forcedEnding?: { ending: EndingId; reason: string };
} {
  const callerWon =
    outcomeOverride === 'WON' ||
    (outcomeOverride !== 'PASSED' && metrics.highBidder === 'caller');

  if (callerWon) {
    const finalBid = Math.min(metrics.currentBid, metrics.bankroll);
    const nextBankroll = Math.max(0, metrics.bankroll - finalBid);
    const nextSpend = metrics.committedSpend + finalBid;
    const resolution: LotResolution = {
      lotNumber: lot.lotNumber,
      title: lot.title,
      outcome: 'WON',
      finalBid,
      winner: 'caller',
      authentic: lot.authentic,
      trueAppraisalValue: lot.trueAppraisalValue,
      forgeryDetected: metrics.forgeryFlagged
    };
    if (!lot.authentic) {
      return {
        resolution,
        nextBankroll,
        nextSpend,
        forcedEnding: {
          ending: 'FORGERY_TRAP',
          reason: `Line 1 won Lot #${lot.lotNumber} (${lot.title}) at ${formatUsd(finalBid)}, later confirmed as a 1926 workshop forgery worth ${formatUsd(lot.trueAppraisalValue)}.`
        }
      };
    }
    return { resolution, nextBankroll, nextSpend };
  }

  const resolution: LotResolution = {
    lotNumber: lot.lotNumber,
    title: lot.title,
    outcome: outcomeOverride === 'PASSED' ? 'PASSED' : 'OUTBID',
    finalBid: metrics.currentBid,
    winner: outcomeOverride === 'PASSED' ? 'passed' : 'rival',
    authentic: lot.authentic,
    trueAppraisalValue: lot.trueAppraisalValue,
    forgeryDetected: metrics.forgeryFlagged || (!lot.authentic && outcomeOverride === 'PASSED')
  };

  return {
    resolution,
    nextBankroll: metrics.bankroll,
    nextSpend: metrics.committedSpend
  };
}

export function evaluatePortfolioEnding(
  bankroll: number,
  resolutions: LotResolution[]
): { ending: EndingId; reason: string } {
  const forgedWin = resolutions.find((r) => r.outcome === 'WON' && !r.authentic);
  if (forgedWin) {
    return {
      ending: 'FORGERY_TRAP',
      reason: `Acquired forged ${forgedWin.title} for ${formatUsd(forgedWin.finalBid)}.`
    };
  }

  const authenticWins = resolutions.filter((r) => r.outcome === 'WON' && r.authentic);
  const totalAppraisal = authenticWins.reduce((sum, r) => sum + r.trueAppraisalValue, 0);
  const totalPaid = authenticWins.reduce((sum, r) => sum + r.finalBid, 0);

  if (authenticWins.length === 0) {
    return {
      ending: 'BANKROLL_EXHAUSTED',
      reason: `Auction closed with zero authentic estate acquisitions and ${formatUsd(bankroll)} idle reserve.`
    };
  }

  if (authenticWins.length === 1 && totalAppraisal < totalPaid && bankroll < 20_000) {
    return {
      ending: 'BANKROLL_EXHAUSTED',
      reason: `Overpaid ${formatUsd(totalPaid)} for a single lot appraised at ${formatUsd(totalAppraisal)}, leaving insufficient solvency (${formatUsd(bankroll)}).`
    };
  }

  return {
    ending: 'MASTER_COLLECTION',
    reason: `Secured ${authenticWins.length} authentic lot(s) appraised at ${formatUsd(totalAppraisal)} for ${formatUsd(totalPaid)} with ${formatUsd(bankroll)} reserve remaining.`
  };
}

export function evaluateVoiceTurn(
  promptText: string,
  metrics: AuctionMetrics,
  lot: LotDefinition
): TurnEvaluation {
  const lower = promptText.toLowerCase();

  // 1. Provenance / UV / Forgery inspection intent
  if (/\b(uv|ultraviolet|blacklight|brushstroke|impasto|loupe|provenance|registry|inspect|authentic|real|fake|forgery|watermark|seal|docket)\b/.test(lower)) {
    const inspected = inspectNextClue(metrics, lot);
    const prefix = lot.authentic
      ? `Appraisal step ${inspected.metrics.inspectionStep} of 3 (${inspected.label}).`
      : `Appraisal warning, step ${inspected.metrics.inspectionStep} of 3 (${inspected.label}).`;
    return {
      metrics: inspected.metrics,
      reply: `${prefix} ${inspected.clue} Current bid holds at ${formatUsd(inspected.metrics.currentBid)}.`,
      actionTag: `INSPECT_${inspected.label.toUpperCase().replace(/\s+/g, '_')}`,
      revealedClue: `${inspected.label}: ${inspected.clue}`,
      advanceToNextLot: false
    };
  }

  // 2. Syndicate bluff challenge
  if (/\b(bluff|challenge|syndicate|baroness|pendelton|kirov|who is bidding|rival|ceiling|fold)\b/.test(lower)) {
    const nextMetrics: AuctionMetrics = {
      ...metrics,
      rivalBluffExposed: true,
      hammerTension: Math.max(25, metrics.hammerTension - 5),
      hammerStage: deriveHammerStage(Math.max(25, metrics.hammerTension - 5))
    };
    const reply = lot.authentic
      ? `${lot.rivalSyndicate} tightens their collar—floor scouts whisper their hard limit sits near ${formatUsd(lot.rivalCeiling)}.`
      : `Baroness Von Hapsburg refuses to sign a warranty on Lot 2. Her Vienna Trust bid looks like a decoy to push telephone paddles into a forgery.`;
    return {
      metrics: nextMetrics,
      reply,
      actionTag: 'CHALLENGE_SYNDICATE',
      advanceToNextLot: false
    };
  }

  // 3. Withdraw / Pass lot
  if (/\b(pass|withdraw|drop|fold|skip|walk away|no bid|decline)\b/.test(lower)) {
    const closed = closeCurrentLot(metrics, lot, 'PASSED');
    const note = !lot.authentic
      ? `Wise restraint on Lot ${lot.lotNumber}. ${lot.title} drops to the floor and is later flagged as a 1926 forgery.`
      : `Line 1 withdraws on Lot ${lot.lotNumber}. ${lot.rivalSyndicate} takes ${lot.title} at ${formatUsd(metrics.currentBid)}.`;
    return {
      metrics: {
        ...metrics,
        hammerTension: 100,
        hammerStage: 'HAMMER_DOWN'
      },
      reply: note,
      actionTag: 'PASS_LOT',
      resolvedLot: closed.resolution,
      advanceToNextLot: true,
      forcedEnding: closed.forcedEnding
    };
  }

  // 4. Close / Accept hammer when Line 1 already holds high bid
  if (/\b(confirm|sold|knock|close|hammer|settle|finalize|lock)\b/.test(lower)) {
    if (metrics.highBidder === 'caller') {
      const closed = closeCurrentLot(metrics, lot, 'WON');
      return {
        metrics: {
          ...metrics,
          bankroll: closed.nextBankroll,
          committedSpend: closed.nextSpend,
          hammerTension: 100,
          hammerStage: 'HAMMER_DOWN'
        },
        reply: `Sold to Line 1! ${lot.title} knocked down at ${formatUsd(closed.resolution.finalBid)}. Remaining bankroll ${formatUsd(closed.nextBankroll)}.`,
        actionTag: 'HAMMER_SOLD',
        resolvedLot: closed.resolution,
        advanceToNextLot: true,
        forcedEnding: closed.forcedEnding
      };
    }
    return {
      metrics,
      reply: `Line 1 does not hold the high paddle yet—${lot.rivalSyndicate} leads at ${formatUsd(metrics.currentBid)}. Raise your bid or pass.`,
      actionTag: 'HOLD_NOT_LEADING',
      advanceToNextLot: false
    };
  }

  // 5. Bid placement
  const parsedBid = parseBidAmountFromSpeech(promptText, metrics.currentBid, lot.openingBid);
  if (parsedBid !== null) {
    if (parsedBid > metrics.bankroll) {
      return {
        metrics,
        reply: `Paddle declined: ${formatUsd(parsedBid)} exceeds your remaining bankroll of ${formatUsd(metrics.bankroll)}. Place a smaller bid or pass Lot ${lot.lotNumber}.`,
        actionTag: 'SOLVENCY_REJECTED',
        advanceToNextLot: false
      };
    }

    const minAllowed =
      metrics.highBidder === 'opening' ? lot.openingBid : metrics.currentBid + 1_000;
    const effectiveBid = Math.max(parsedBid, minAllowed);

    if (effectiveBid > metrics.bankroll) {
      return {
        metrics,
        reply: `Minimum valid increment is ${formatUsd(minAllowed)}, which exceeds your ${formatUsd(metrics.bankroll)} reserve. You may withdraw with paddle 9.`,
        actionTag: 'SOLVENCY_REJECTED',
        advanceToNextLot: false
      };
    }

    const wasJump = effectiveBid - metrics.currentBid >= 5_000;
    const rivalResult = resolveRivalCounter(
      { ...metrics, currentBid: effectiveBid },
      lot,
      effectiveBid,
      wasJump
    );

    // Ensure rival counter never pushes required price blindly—if rival counters above caller bankroll, inform caller
    const nextMetrics: AuctionMetrics = {
      ...metrics,
      currentBid: rivalResult.nextBid,
      highBidder: rivalResult.highBidder,
      rivalActive: rivalResult.rivalActive,
      hammerTension: rivalResult.tension,
      hammerStage: deriveHammerStage(rivalResult.tension)
    };

    return {
      metrics: nextMetrics,
      reply: `Line 1 bids ${formatUsd(effectiveBid)}. ${rivalResult.note}`,
      actionTag: wasJump ? 'JUMP_BID' : 'INCREMENT_BID',
      advanceToNextLot: false
    };
  }

  // 6. Status / Roster / Fallback inquiry
  const tensionPhrase =
    metrics.hammerStage === 'GOING_TWICE'
      ? 'Gavel raised at going twice.'
      : metrics.hammerStage === 'GOING_ONCE'
        ? 'Going once on the floor.'
        : 'Bidding open on the rostrum.';

  return {
    metrics,
    reply: `Lot ${lot.lotNumber}: ${lot.title}, current bid ${formatUsd(metrics.currentBid)}, reserve bankroll ${formatUsd(metrics.bankroll)}. ${tensionPhrase} Say a bid amount, ask for UV provenance, or use paddle keys 1, 2, 3, or 9.`,
    actionTag: 'ROSTRUM_STATUS',
    advanceToNextLot: false
  };
}

export function applyDtmfPaddle(
  digit: string,
  metrics: AuctionMetrics,
  lot: LotDefinition
): TurnEvaluation {
  if (digit === '1') {
    const targetBid =
      metrics.highBidder === 'opening' ? lot.openingBid : metrics.currentBid + 1_000;
    if (targetBid > metrics.bankroll) {
      return {
        metrics,
        reply: `Paddle 1 (+$1,000) declined: ${formatUsd(targetBid)} exceeds remaining bankroll ${formatUsd(metrics.bankroll)}.`,
        actionTag: 'DTMF_1_SOLVENCY_CAP',
        advanceToNextLot: false
      };
    }
    const rivalResult = resolveRivalCounter(metrics, lot, targetBid, false);
    const nextMetrics: AuctionMetrics = {
      ...metrics,
      currentBid: rivalResult.nextBid,
      highBidder: rivalResult.highBidder,
      rivalActive: rivalResult.rivalActive,
      hammerTension: rivalResult.tension,
      hammerStage: deriveHammerStage(rivalResult.tension)
    };
    return {
      metrics: nextMetrics,
      reply: `Paddle 1 registers ${formatUsd(targetBid)}. ${rivalResult.note}`,
      actionTag: 'DTMF_1_BID_1K',
      advanceToNextLot: false
    };
  }

  if (digit === '2') {
    const targetBid = metrics.currentBid + 5_000;
    if (targetBid > metrics.bankroll) {
      return {
        metrics,
        reply: `Paddle 2 (+$5,000 jump bid) declined: ${formatUsd(targetBid)} exceeds remaining bankroll ${formatUsd(metrics.bankroll)}.`,
        actionTag: 'DTMF_2_SOLVENCY_CAP',
        advanceToNextLot: false
      };
    }
    const rivalResult = resolveRivalCounter(metrics, lot, targetBid, true);
    const nextMetrics: AuctionMetrics = {
      ...metrics,
      currentBid: rivalResult.nextBid,
      highBidder: rivalResult.highBidder,
      rivalActive: rivalResult.rivalActive,
      hammerTension: rivalResult.tension,
      hammerStage: deriveHammerStage(rivalResult.tension)
    };
    return {
      metrics: nextMetrics,
      reply: `Paddle 2 jump-bids ${formatUsd(targetBid)}. ${rivalResult.note}`,
      actionTag: 'DTMF_2_JUMP_5K',
      advanceToNextLot: false
    };
  }

  if (digit === '3') {
    const inspected = inspectNextClue(metrics, lot);
    return {
      metrics: inspected.metrics,
      reply: `Paddle 3 requests ${inspected.label}: ${inspected.clue}`,
      actionTag: 'DTMF_3_APPRAISAL',
      revealedClue: `${inspected.label}: ${inspected.clue}`,
      advanceToNextLot: false
    };
  }

  if (digit === '9') {
    const closed = closeCurrentLot(metrics, lot, 'PASSED');
    const note = !lot.authentic
      ? `Paddle 9 withdraws from Lot ${lot.lotNumber}. Forged ${lot.title} passes to the Vienna Trust, preserving your bankroll at ${formatUsd(metrics.bankroll)}.`
      : `Paddle 9 withdraws from Lot ${lot.lotNumber}. ${lot.rivalSyndicate} takes ${lot.title} at ${formatUsd(metrics.currentBid)}.`;
    return {
      metrics: {
        ...metrics,
        hammerTension: 100,
        hammerStage: 'HAMMER_DOWN'
      },
      reply: note,
      actionTag: 'DTMF_9_WITHDRAW',
      resolvedLot: closed.resolution,
      advanceToNextLot: true,
      forcedEnding: closed.forcedEnding
    };
  }

  return {
    metrics,
    reply: `Paddle tone ${digit} unassigned. Use 1 for plus one thousand, 2 for plus five thousand jump bid, 3 for provenance inspection, or 9 to withdraw.`,
    actionTag: 'DTMF_UNMAPPED',
    advanceToNextLot: false
  };
}
