# AuctionHouse 1928 (`auctionhouse-twilio-npc`)

**Track 2: The Voice NPC** entry for the Twilio Voice AI Hackathon — an interactive 1928 New York Art-Deco estate auctioneer & forgery appraisal Voice NPC built on **Twilio `<ConversationRelay>`**, featuring real-time `AbortController` gavel barge-in, 4-channel DTMF telephone paddle controls, rival floor syndicate bidding AI, and the **Sterling & Vance Auction Hall** Catalogue Console.

- **Live Standalone Preview (GitHub Pages):** https://cocvn157.github.io/auctionhouse-twilio-npc/
- **Demo Video (MP4):** https://cdn.jsdelivr.net/gh/cocvn157/auctionhouse-twilio-npc@media/auctionhouse-demo.mp4
- **Screenshot:** [demo/screenshot.png](demo/screenshot.png)

## Setting & Core Mechanics

You dial into **Sterling & Vance Auction Hall (New York, 1928)** on Telephone Line 1 with a strict **$100,000** estate credit line. Across the rostrum stands **Auctioneer Julian Sterling**, taking bids against three rival floor syndicates across three lots:

| Lot | Title | Opening | Rival Syndicate (Ceiling) | Authenticity | True Appraisal |
| --- | --- | --- | --- | --- | --- |
| `LOT-1928-A` | Nocturne in Obsidian & Brass (1919) | `$18,000` | Beacon Hill Syndicate (`$31,000`) | Authentic | `$44,000` |
| `LOT-1928-B` | Vandermeer Emerald Automaton (1894) | `$22,000` | Vienna Trust (`$36,000`) | **1926 Forgery** | `$2,500` |
| `LOT-1928-C` | Astronomicus First Folio & Brass Astrolabe (1687) | `$26,000` | Galerie du Nord (`$45,000`) | Authentic | `$68,000` |

### Voice NPC & ConversationRelay Features

- **`AbortController` Gavel Barge-In (`interrupt`):** Interrupt Julian Sterling mid-countdown (`Going once, going twice...`) at any moment. An inbound `interrupt` frame aborts both the token streamer and any in-flight LLM `AbortSignal`, freezing hammer tension so you can inspect provenance or counter-bid.
- **DTMF Telephone Paddle (`1 / 2 / 3 / 9`):**
  - `1` — **+$1,000 Paddle Bid** (standard house increment, solvency-checked)
  - `2` — **+$5,000 Jump Bid** (pressures rival syndicate ceilings)
  - `3` — **UV & Provenance Scan** (cycles UV blacklight, 10x loupe, and exhibition docket registry clues)
  - `9` — **Withdraw / Pass Lot** (yields the lot safely—critical to dodge the forged Lot #2)
- **Syndicate Bluff Challenges & Forgery Appraisal:** Ask Sterling to inspect UV fluorescence, check brush impasto/hallmarks, or challenge Baroness Von Hapsburg's warrant before committing capital.
- **Three Deterministic Endings:**
  - `MASTER_COLLECTION`: Secured authentic estate lots inside your `$100,000` credit line while avoiding Lot #2.
  - `FORGERY_TRAP`: Hammer fell on Line 1 for the counterfeit Vandermeer Automaton.
  - `BANKROLL_EXHAUSTED`: Credit line depleted without a solvent authentic collection.

## Architecture & Endpoints

- `POST /twiml`: Returns Twilio TwiML `<Response><Connect action=".../auction-ledger"><ConversationRelay url="wss://.../ws/conversation-relay" dtmfDetection="true" interruptible="true" .../></Connect></Response>`.
- `WS /ws/conversation-relay`: Handles `setup`, `prompt`, `interrupt`, `dtmf`, and `error` inbound frames and streams `text` tokens + `end` handoff frames.
- `WS /ws/ops-feed`: Live telemetry, transcript, and JSON wire-frame broadcast to the Sterling & Vance Catalogue Console.
- `POST /auction-ledger` & `GET /auction-ledger`: Persists and returns PII-scrubbed settlement summaries (masks phone numbers, strips emails/tokens, preserves `CallSid` & ending enums).
- `POST /api/outbound-call`: Dispatches an outbound Twilio PSTN call when Twilio credentials are configured, or returns a validated E.164 dry-run preview locally.
- `GET /api/health` & `GET /api/sessions`: Server health and active session inspection.

## Local Development & Verification

```bash
npm install
npm run typecheck
npm test
npm run build
npm start
```

Open `http://127.0.0.1:8787` for the live Express + WebSocket console (or deploy `dist/` statically—the UI automatically falls back to an in-browser ConversationRelay simulation when hosted on GitHub Pages).

## Environment Configuration

Copy `.env.example` to `.env` for local Twilio PSTN or optional LLM dialogue enrichment (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`). Leave LLM keys unset to run the deterministic offline auctioneer engine.

## License

MIT License — Copyright (c) 2026 Luu Quoc Trung (`@cocvn157`)
