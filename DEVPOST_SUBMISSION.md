# AuctionHouse 1928 — Devpost Submission

## Project Title
**AuctionHouse 1928** — Sterling & Vance Art-Deco Estate Auctioneer & Forgery Appraisal Voice NPC

## Hackathon Track
**Track 2: The Voice NPC** (Twilio Voice AI Hackathon)

## Tagline
Outbid rival 1928 New York syndicates, barge in on the auctioneer's gavel countdown, and spot a UV-reactive forgery over live Twilio `<ConversationRelay>`.

## Links
- **GitHub Repository:** https://github.com/cocvn157/auctionhouse-twilio-npc
- **Live Interactive Demo:** https://cocvn157.github.io/auctionhouse-twilio-npc/
- **Video Demo (MP4):** https://cdn.jsdelivr.net/gh/cocvn157/auctionhouse-twilio-npc@media/auctionhouse-demo.mp4

## Inspiration
Phone bidding at high-stakes estate auctions is inherently voice-first and interruption-driven: you cannot wait politely for an auctioneer to finish saying *"Going once, going twice, sold"* before shouting your counter-bid or calling for a provenance check. **AuctionHouse 1928** turns Twilio `<ConversationRelay>` into a tense, tactile 1928 New York auction floor where timing, barge-in, DTMF paddle precision, and forensic skepticism decide your fortune.

## What It Does
- **Character & Floor Conflict:** You dial into **Sterling & Vance Auction Hall (New York, 1928)** on Line 1 with a **$100,000** buyer credit line against **Auctioneer Julian Sterling** and three rival floor syndicates (*Beacon Hill Syndicate*, *Vienna Trust*, and *Galerie du Nord*).
- **Real-Time Gavel Barge-In (`AbortController`):** Sending an `interrupt` frame mid-utterance immediately aborts Sterling's outbound token stream and any pending LLM `AbortSignal`, freezing hammer tension (`GOING_TWICE` -> `GOING_ONCE`) so the caller can bid or inspect.
- **4-Channel DTMF Telephone Paddle:**
  - `1`: `+$1,000` standard increment bid
  - `2`: `+$5,000` jump bid to intimidate rival ceilings
  - `3`: UV blacklight, 10x loupe, and archive docket inspection
  - `9`: Withdraw / pass the current lot
- **Forgery Trap & Solvency Physics:** Lot #2 (*Vandermeer Emerald Automaton*) is a 1926 workshop counterfeit hyped by Baroness Von Hapsburg. Inspecting UV/loupe clues and challenging her bluff lets you pass safely with `9`, preserving capital for Lot #3 (*1687 Astronomicus Folio*).
- **Dual-Mode Art-Deco Catalogue UI:** Connects natively via Express + WebSocket (`/ws/conversation-relay` & `/ws/ops-feed`) when self-hosted, and degrades seamlessly to an in-browser relay engine on GitHub Pages.

## How We Built It
- **Backend (`server/` + `shared/`):** TypeScript + Express 5 + `ws` implementing `POST /twiml`, `WS /ws/conversation-relay`, `WS /ws/ops-feed`, `POST /auction-ledger` (with regex/key PII scrubbing), and `POST /api/outbound-call`.
- **Frontend (`web/`):** React 19 + Vite + Lucide icons + bundled IBM Plex Sans/Mono in an editorial cream-vellum & antique-brass palette (`#FAF7F2` / `#1C1917` / `#92400E` / `#065F46`), featuring a custom SVG Hammer Tension & Provenance X-Ray Meter, DTMF Paddle Keypad, and live WS Wire & Settlement Ledger inspector.
- **Testing:** 51 automated Vitest tests covering auction hammer state transitions, bankroll solvency bounds, rival syndicate AI ceilings, forgery detection, live loopback WebSocket `setup`/`prompt`/`interrupt`/`dtmf` frames, TwiML XML escaping, HMAC-SHA1 signature verification, and PII scrubbing.

## What's Next
- Multi-bidder conference bridge where two live PSTN callers compete in the same Sterling & Vance room against floor syndicates.
- Custom voice-cloned period room ambience via `<Play>` audio cues synced to hammer fall.
