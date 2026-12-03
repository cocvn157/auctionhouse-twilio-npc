export type EndingId =
  | 'MASTER_COLLECTION'
  | 'FORGERY_TRAP'
  | 'BANKROLL_EXHAUSTED';

export type AuctioneerMood = 'composed' | 'pressing' | 'skeptical' | 'closing';

export type HammerStage =
  | 'OPENING'
  | 'COMPETING'
  | 'GOING_ONCE'
  | 'GOING_TWICE'
  | 'HAMMER_DOWN';

export type DtmfPaddleDigit = '1' | '2' | '3' | '9';

export interface SetupMessage {
  type: 'setup';
  sessionId: string;
  callSid: string;
  from: string;
  to: string;
  direction: 'inbound' | 'outbound-api' | 'outbound-dial';
  callerName?: string;
  customParameters?: Record<string, string>;
}

export interface PromptMessage {
  type: 'prompt';
  voicePrompt: string;
  lang?: string;
  last?: boolean;
}

export interface InterruptMessage {
  type: 'interrupt';
  utteranceUntilInterrupt: string;
  durationUntilInterruptMs: number;
}

export interface DtmfMessage {
  type: 'dtmf';
  digit: string;
}

export interface ErrorMessage {
  type: 'error';
  description: string;
}

export type ConversationRelayInbound =
  | SetupMessage
  | PromptMessage
  | InterruptMessage
  | DtmfMessage
  | ErrorMessage;

export interface TextTokenMessage {
  type: 'text';
  token: string;
  last: boolean;
  interruptible?: boolean;
  preemptible?: boolean;
}

export interface PlayMediaMessage {
  type: 'play';
  source: string;
  loop?: number;
  interruptible?: boolean;
  preemptible?: boolean;
}

export interface SendDigitsMessage {
  type: 'sendDigits';
  digits: string;
}

export interface EndSessionMessage {
  type: 'end';
  handoffData?: string;
}

export type ConversationRelayOutbound =
  | TextTokenMessage
  | PlayMediaMessage
  | SendDigitsMessage
  | EndSessionMessage;

export interface LotDefinition {
  lotNumber: 1 | 2 | 3;
  code: string;
  title: string;
  year: string;
  medium: string;
  openingBid: number;
  reservePrice: number;
  rivalSyndicate: string;
  rivalCeiling: number;
  authentic: boolean;
  trueAppraisalValue: number;
  uvClue: string;
  loupeClue: string;
  registryClue: string;
}

export interface LotResolution {
  lotNumber: 1 | 2 | 3;
  title: string;
  outcome: 'WON' | 'PASSED' | 'OUTBID';
  finalBid: number;
  winner: 'caller' | 'rival' | 'passed';
  authentic: boolean;
  trueAppraisalValue: number;
  forgeryDetected: boolean;
}

export interface AuctionMetrics {
  bankroll: number;
  initialBankroll: number;
  committedSpend: number;
  currentLotNumber: 1 | 2 | 3;
  currentBid: number;
  highBidder: 'opening' | 'caller' | 'rival';
  hammerTension: number;
  hammerStage: HammerStage;
  provenanceScore: number;
  inspectionStep: number;
  forgeryFlagged: boolean;
  rivalActive: boolean;
  rivalBluffExposed: boolean;
}

export interface AuctionSample {
  turn: number;
  lotNumber: number;
  currentBid: number;
  bankroll: number;
  hammerTension: number;
  provenanceScore: number;
  event: string;
}

export interface TranscriptEntry {
  id: string;
  speaker: 'sterling' | 'bidder' | 'system';
  text: string;
  timestamp: string;
  interrupted?: boolean;
  dtmf?: string;
  actionTag?: string;
}

export interface WireFrameLog {
  id: string;
  seq: number;
  direction: 'in' | 'out';
  frameType: string;
  payload: ConversationRelayInbound | ConversationRelayOutbound;
  timestamp: string;
}

export interface AuctionHandoffPayload {
  outcome: EndingId;
  house: string;
  auctioneer: string;
  callSid: string;
  sessionId: string;
  callerMasked: string;
  bankrollRemaining: number;
  totalSpent: number;
  portfolioAppraisalValue: number;
  lotsWon: number;
  forgeryAvoided: boolean;
  resolutions: LotResolution[];
  dtmfSequence: string[];
  turnCount: number;
  bargeInCount: number;
  summary: string;
  timestamp: string;
}

export interface AuctionSnapshot {
  sessionId: string;
  callSid: string;
  callerMasked: string;
  status: 'idle' | 'live' | 'ended';
  mood: AuctioneerMood;
  metrics: AuctionMetrics;
  activeLot: LotDefinition;
  revealedClues: string[];
  resolutions: LotResolution[];
  history: AuctionSample[];
  dtmfHistory: string[];
  bargeInCount: number;
  turnCount: number;
  ending: EndingId | null;
  endingReason: string | null;
  handoffPayload: AuctionHandoffPayload | null;
  lastInterruptedUtterance: string | null;
}

export interface OpsFeedEvent {
  kind: 'snapshot' | 'transcript' | 'wire' | 'handoff';
  sessionId: string;
  snapshot?: AuctionSnapshot;
  transcriptEntry?: TranscriptEntry;
  wireFrame?: WireFrameLog;
  handoff?: AuctionHandoffPayload;
}

export interface AuctionLedgerRecord {
  ledgerId: string;
  callSid: string;
  receivedAt: string;
  settlement: Record<string, unknown>;
}

export function maskPhoneNumber(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return '+1***1928';
  const tail = digits.slice(-4);
  const prefix = digits.startsWith('+') ? digits.slice(0, 2) : '+1';
  return `${prefix}***${tail}`;
}

export function scrubString(value: string): string {
  return value
    .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[REDACTED_PHONE]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    .replace(/\b(?:Bearer\s+)?[A-Za-z0-9_-]{24,}\b/g, (match) => {
      if (/^CA[0-9a-f]{32}$/i.test(match)) return match;
      if (/^(MASTER_COLLECTION|FORGERY_TRAP|BANKROLL_EXHAUSTED)$/.test(match)) return match;
      return '[REDACTED_TOKEN]';
    });
}

const SENSITIVE_KEYS = new Set([
  'phone',
  'from',
  'to',
  'caller',
  'authtoken',
  'token',
  'secret',
  'apikey',
  'password',
  'authorization'
]);

export function scrubAuctionObject(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    const normalizedKey = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (SENSITIVE_KEYS.has(normalizedKey)) {
      if (typeof v === 'string' && (normalizedKey === 'phone' || normalizedKey === 'from' || normalizedKey === 'to')) {
        out[k] = maskPhoneNumber(v);
      } else {
        out[k] = '[REDACTED]';
      }
      continue;
    }
    if (typeof v === 'string') {
      out[k] = scrubString(v);
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        typeof item === 'string'
          ? scrubString(item)
          : item && typeof item === 'object'
            ? scrubAuctionObject(item as Record<string, unknown>)
            : item
      );
    } else if (v && typeof v === 'object') {
      out[k] = scrubAuctionObject(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function serializeHandoffData(payload: AuctionHandoffPayload): string {
  const scrubbed = scrubAuctionObject(payload as unknown as Record<string, unknown>);
  return JSON.stringify(scrubbed);
}
