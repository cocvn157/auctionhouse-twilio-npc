import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildAuctionEndTwiML,
  buildConversationRelayTwiML,
  escapeXml,
  parseRequestPayload,
  verifyTwilioSignature
} from '../server/twiml.ts';
import {
  maskPhoneNumber,
  scrubAuctionObject,
  scrubString,
  serializeHandoffData
} from '../shared/protocol.ts';

describe('TwiML Escaping, Signature Verification & Ledger Scrubbing', () => {
  it('escapes XML special characters safely', () => {
    expect(escapeXml(`A & B <"tag"> 'quote'`)).toBe(
      'A &amp; B &lt;&quot;tag&quot;&gt; &apos;quote&apos;'
    );
  });

  it('builds valid ConversationRelay TwiML with dtmfDetection and interruptible enabled', () => {
    const xml = buildConversationRelayTwiML({
      wsUrl: 'wss://auctionhouse.example.com/ws/conversation-relay?a=1&b=2',
      ledgerActionUrl: 'https://auctionhouse.example.com/auction-ledger',
      customParameters: { callSid: 'CA001928', bidderTag: 'VIP<1>' }
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('dtmfDetection="true"');
    expect(xml).toContain('interruptible="true"');
    expect(xml).toContain('a=1&amp;b=2');
    expect(xml).toContain('value="VIP&lt;1&gt;"');
  });

  it('renders outcome-specific end TwiML for all 3 endings', () => {
    expect(buildAuctionEndTwiML('MASTER_COLLECTION')).toContain('Master collection confirmed');
    expect(buildAuctionEndTwiML('FORGERY_TRAP')).toContain('1926 workshop forgery');
    expect(buildAuctionEndTwiML('BANKROLL_EXHAUSTED')).toContain('credit reserve exhausted');
  });

  it('verifies authentic Twilio HMAC-SHA1 request signatures', () => {
    const authToken = 'example-local-test-token-value';
    const url = 'https://auctionhouse.example.com/twiml';
    const params = { CallSid: 'CA1234', From: '+15550191928' };
    const data = `${url}CallSidCA1234From+15550191928`;
    const sig = crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');

    expect(verifyTwilioSignature(url, params, sig, authToken)).toBe(true);
    expect(verifyTwilioSignature(`${url}?tampered=1`, params, sig, authToken)).toBe(false);
    expect(verifyTwilioSignature(url, params, sig, 'wrong-token')).toBe(false);
    expect(verifyTwilioSignature(url, params, '', authToken)).toBe(false);
  });

  it('parses URL-encoded, JSON, and empty request payloads cleanly', () => {
    expect(parseRequestPayload('')).toEqual({});
    expect(parseRequestPayload('CallSid=CA99&From=%2B15550191928')).toEqual({
      CallSid: 'CA99',
      From: '+15550191928'
    });
    expect(parseRequestPayload('{"to":"+15550191928","count":2}', 'application/json')).toEqual({
      to: '+15550191928',
      count: '2'
    });
    expect(parseRequestPayload('{not-json', 'application/json')).toEqual({});
  });

  it('masks phone numbers to last 4 digits', () => {
    expect(maskPhoneNumber('+14155550199')).toBe('+1***0199');
    expect(maskPhoneNumber('')).toBe('+1***1928');
  });

  it('scrubs inline PII/tokens while preserving CallSid and ending enums', () => {
    const scrubbed = scrubString(
      'Call CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa ended MASTER_COLLECTION for user@test.org phone 415-555-0199 bearer abcdefghijklmnopqrstuvwxyz1234'
    );
    expect(scrubbed).toContain('CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(scrubbed).toContain('MASTER_COLLECTION');
    expect(scrubbed).toContain('[REDACTED_EMAIL]');
    expect(scrubbed).toContain('[REDACTED_PHONE]');
    expect(scrubbed).toContain('[REDACTED_TOKEN]');
  });

  it('recursively scrubs sensitive object keys and serializes handoff payload safely', () => {
    const obj = scrubAuctionObject({
      phone: '+14155550199',
      authToken: 'secret-value-here',
      nested: {
        apiKey: 'another-secret',
        note: 'Email ops@sterling.test'
      }
    });
    expect(obj.phone).toBe('+1***0199');
    expect(obj.authToken).toBe('[REDACTED]');
    expect((obj.nested as Record<string, unknown>).apiKey).toBe('[REDACTED]');
    expect((obj.nested as Record<string, unknown>).note).toContain('[REDACTED_EMAIL]');

    const json = serializeHandoffData({
      outcome: 'MASTER_COLLECTION',
      house: 'Sterling & Vance Auction Hall',
      auctioneer: 'Julian Sterling',
      callSid: 'CAbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      sessionId: 'ah28-1',
      callerMasked: '+1***1928',
      bankrollRemaining: 22_000,
      totalSpent: 78_000,
      portfolioAppraisalValue: 112_000,
      lotsWon: 2,
      forgeryAvoided: true,
      resolutions: [],
      dtmfSequence: ['3', '9'],
      turnCount: 6,
      bargeInCount: 1,
      summary: 'Settled cleanly',
      timestamp: '2026-12-03T08:00:00Z'
    });
    expect(JSON.parse(json).outcome).toBe('MASTER_COLLECTION');
  });

  it('scrubs arrays of nested objects and preserves numeric/boolean fields', () => {
    const scrubbed = scrubAuctionObject({
      lotsWon: 2,
      forgeryAvoided: true,
      items: [
        { caller: '+14155550101', note: 'Email collector@museum.org' },
        'Call 212-555-0188 immediately'
      ]
    });
    expect(scrubbed.lotsWon).toBe(2);
    expect(scrubbed.forgeryAvoided).toBe(true);
    const items = scrubbed.items as Array<Record<string, unknown> | string>;
    expect((items[0] as Record<string, unknown>).caller).toBe('[REDACTED]');
    expect((items[0] as Record<string, unknown>).note).toContain('[REDACTED_EMAIL]');
    expect(items[1]).toContain('[REDACTED_PHONE]');
  });

  it('rejects Twilio signature validation when signature length differs or headers missing', () => {
    expect(verifyTwilioSignature('https://x.test/twiml', {}, 'short', 'tok')).toBe(false);
    expect(verifyTwilioSignature('https://x.test/twiml', {}, 'sig', '')).toBe(false);
  });

  it('includes default voice and Deepgram transcription provider in ConversationRelay TwiML', () => {
    const xml = buildConversationRelayTwiML({
      wsUrl: 'wss://example.test/ws/conversation-relay',
      ledgerActionUrl: 'https://example.test/auction-ledger'
    });
    expect(xml).toContain('transcriptionProvider="Deepgram"');
    expect(xml).toContain('Google.en-US-Chirp3-HD-Charon');
    expect(xml).toContain('<Parameter name="auctioneer" value="Julian Sterling" />');
  });
});
