import crypto from 'node:crypto';
import type { EndingId } from '../shared/protocol.ts';
import {
  AUCTIONEER_NAME,
  ERA_LABEL,
  HOUSE_NAME,
  getWelcomeGreeting
} from '../shared/auctionCatalog.ts';

export interface TwimlOptions {
  wsUrl: string;
  ledgerActionUrl: string;
  welcomeGreeting?: string;
  voice?: string;
  transcriptionProvider?: string;
  customParameters?: Record<string, string>;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildConversationRelayTwiML(options: TwimlOptions): string {
  const voice =
    options.voice ||
    process.env.CONVERSATION_RELAY_VOICE ||
    'Google.en-US-Chirp3-HD-Charon';
  const transcriptionProvider = options.transcriptionProvider || 'Deepgram';
  const greeting = options.welcomeGreeting || getWelcomeGreeting();

  const params: Record<string, string> = {
    house: HOUSE_NAME,
    auctioneer: AUCTIONEER_NAME,
    era: ERA_LABEL,
    ...(options.customParameters || {})
  };

  const paramTags = Object.entries(params)
    .map(
      ([name, val]) =>
        `      <Parameter name="${escapeXml(name)}" value="${escapeXml(val)}" />`
    )
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    `  <Connect action="${escapeXml(options.ledgerActionUrl)}" method="POST">`,
    `    <ConversationRelay url="${escapeXml(options.wsUrl)}" welcomeGreeting="${escapeXml(greeting)}" dtmfDetection="true" interruptible="true" voice="${escapeXml(voice)}" transcriptionProvider="${escapeXml(transcriptionProvider)}">`,
    paramTags,
    '    </ConversationRelay>',
    '  </Connect>',
    '</Response>'
  ].join('\n');
}

export function buildAuctionEndTwiML(outcome: EndingId | string): string {
  let spoken =
    'Sterling and Vance settlement ledger archived. Closing telephone bidder line.';
  if (outcome === 'MASTER_COLLECTION') {
    spoken =
      'Master collection confirmed in the Sterling and Vance estate ledger. Thank you for bidding on Line 1.';
  } else if (outcome === 'FORGERY_TRAP') {
    spoken =
      'Auction compliance notice: Lot 2 flagged as a 1926 workshop forgery. Ledger sealed for review.';
  } else if (outcome === 'BANKROLL_EXHAUSTED') {
    spoken =
      'Line 1 credit reserve exhausted before securing a solvent collection. Closing auction relay.';
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    `  <Say>${escapeXml(spoken)}</Say>`,
    '  <Hangup/>',
    '</Response>'
  ].join('\n');
}

export function parseRequestPayload(
  rawBody: string,
  contentType = ''
): Record<string, string> {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    return {};
  }
  if (contentType.includes('application/json') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        result[k] = typeof v === 'string' ? v : JSON.stringify(v);
      }
      return result;
    } catch {
      return {};
    }
  }
  const params = new URLSearchParams(trimmed);
  const out: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    out[key] = value;
  }
  return out;
}

export function verifyTwilioSignature(
  fullUrl: string,
  params: Record<string, string>,
  signatureHeader: string,
  authToken: string
): boolean {
  if (!signatureHeader || !authToken) {
    return false;
  }
  const sortedKeys = Object.keys(params).sort();
  let data = fullUrl;
  for (const key of sortedKeys) {
    data += key + params[key];
  }
  const expected = crypto
    .createHmac('sha1', authToken)
    .update(data, 'utf8')
    .digest('base64');

  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
