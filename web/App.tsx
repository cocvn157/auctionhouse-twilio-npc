import { useEffect, useRef, useState } from 'react';
import {
  Gavel,
  Hand,
  Mic,
  MicOff,
  PhoneCall,
  RotateCcw,
  Send,
  Volume2,
  VolumeX
} from 'lucide-react';
import {
  ENDING_DETAILS,
  ESTATE_LOTS,
  formatUsd
} from '../shared/auctionCatalog.ts';
import { HammerMeterSvg } from './components/HammerMeterSvg.tsx';
import { PaddleDtmf } from './components/PaddleDtmf.tsx';
import { WireLedgerPanel } from './components/WireLedgerPanel.tsx';
import { useAuctionSession } from './hooks/useAuctionSession.ts';

const QUICK_PROMPTS = [
  {
    label: 'Inspect UV',
    text: 'Julian, shine the UV blacklight and check provenance before I bid.'
  },
  {
    label: 'Challenge syndicate',
    text: 'Call the syndicate bluff—is the rival floor bidder backed by a real warrant?'
  },
  {
    label: 'Bid +$5,000',
    text: 'Jump bid plus 5000 on Line 1.'
  },
  {
    label: 'Bid $32,000',
    text: 'Line 1 bids $32,000 on the current lot.'
  },
  {
    label: 'Knock it down',
    text: 'Confirm high paddle and knock the hammer down now.'
  },
  {
    label: 'Withdraw lot',
    text: 'Line 1 withdraws and passes this lot.'
  }
];

export function App() {
  const {
    snapshot,
    transcript,
    wireFrames,
    ledgerRecords,
    streamingText,
    isStreaming,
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
  } = useAuctionSession();

  const [promptInput, setPromptInput] = useState('');
  const transcriptBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = transcriptBoxRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcript.length, streamingText]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = promptInput.trim();
    if (!cleaned || snapshot.status === 'ended') return;
    if (snapshot.status === 'idle') {
      startCall();
    }
    if (isStreaming) {
      triggerInterrupt();
    }
    sendPrompt(cleaned);
    setPromptInput('');
  };

  const handleQuickPrompt = (text: string) => {
    if (snapshot.status === 'ended') return;
    if (snapshot.status === 'idle') {
      startCall();
    }
    if (isStreaming) {
      triggerInterrupt();
    }
    sendPrompt(text);
  };

  const { metrics, activeLot, resolutions } = snapshot;
  const endingInfo = snapshot.ending ? ENDING_DETAILS[snapshot.ending] : null;
  const controlsDisabled = snapshot.status !== 'live';

  const moodTone =
    snapshot.mood === 'composed'
      ? 'dot-emerald'
      : snapshot.mood === 'closing'
        ? 'dot-crimson'
        : 'dot-brass';

  const authenticWonCount = resolutions.filter((r) => r.outcome === 'WON' && r.authentic).length;

  return (
    <div className="catalogue-shell">
      <header className="top-bar">
        <div className="brand-group">
          <svg
            width="28"
            height="28"
            viewBox="0 0 32 32"
            aria-hidden="true"
            className="brand-mark"
          >
            <rect width="32" height="32" rx="6" fill="#FAF7F2" stroke="#92400E" strokeWidth="1.5" />
            <path
              d="M9 22h14M16 8v6M12 14h8l-1 4h-6z"
              stroke="#1C1917"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
          <div className="brand-copy">
            <h1 className="brand-title">AuctionHouse 1928</h1>
            <span className="brand-meta">Sterling &amp; Vance Auction Hall · Julian Sterling</span>
          </div>
        </div>

        <div className="top-actions">
          <div className="status-cluster">
            <span className={`status-dot ${moodTone}`} />
            <span className="mono-meta">
              {transportMode === 'live-ws' ? 'Live WebSocket' : 'Browser Relay'}
            </span>
            <span className="meta-divider" aria-hidden="true">/</span>
            <span className="mono-meta">Rostrum: {snapshot.mood}</span>
          </div>

          <button
            type="button"
            onClick={() => setTtsEnabled(!ttsEnabled)}
            className="btn-secondary icon-btn"
            aria-label={ttsEnabled ? 'Mute voice synthesis' : 'Enable voice synthesis'}
          >
            {ttsEnabled ? <Volume2 size={16} strokeWidth={1.5} /> : <VolumeX size={16} strokeWidth={1.5} />}
            <span>{ttsEnabled ? 'Audio On' : 'Audio Muted'}</span>
          </button>

          <button type="button" onClick={startCall} className="btn-primary">
            {snapshot.status === 'idle' ? (
              <PhoneCall size={16} strokeWidth={1.5} />
            ) : (
              <RotateCcw size={16} strokeWidth={1.5} />
            )}
            <span>
              {snapshot.status === 'idle' ? 'Open Line 1' : 'Reset Auction'}
            </span>
          </button>
        </div>
      </header>

      <main className="catalogue-main">
        <section className="stat-row" aria-label="Auction Credit and Bid Summary">
          <div className="stat-card">
            <span className="stat-label">Remaining Credit Line</span>
            <div className="stat-value-line">
              <span
                className={`stat-value ${
                  metrics.bankroll >= 40_000
                    ? 'val-emerald'
                    : metrics.bankroll >= 20_000
                      ? 'val-brass'
                      : 'val-crimson'
                }`}
              >
                {formatUsd(metrics.bankroll)}
              </span>
              <span className="stat-ref">of {formatUsd(metrics.initialBankroll)}</span>
            </div>
          </div>

          <div className="stat-card">
            <span className="stat-label">Current Floor Bid</span>
            <div className="stat-value-line">
              <span className="stat-value">{formatUsd(metrics.currentBid)}</span>
              <span className="stat-ref">
                {metrics.highBidder === 'caller'
                  ? 'Line 1 leads'
                  : metrics.highBidder === 'rival'
                    ? 'Syndicate leads'
                    : `Open ${formatUsd(activeLot.openingBid)}`}
              </span>
            </div>
          </div>

          <div className="stat-card">
            <span className="stat-label">Provenance Confidence</span>
            <div className="stat-value-line">
              <span
                className={`stat-value ${
                  metrics.forgeryFlagged
                    ? 'val-crimson'
                    : metrics.provenanceScore >= 75
                      ? 'val-emerald'
                      : 'val-brass'
                }`}
              >
                {metrics.provenanceScore}%
              </span>
              <span className="stat-ref">
                {metrics.forgeryFlagged ? 'Forgery alert' : `${metrics.inspectionStep}/3 checks`}
              </span>
            </div>
          </div>

          <div className="stat-card">
            <span className="stat-label">Estate Acquisitions</span>
            <div className="stat-value-line">
              <span className="stat-value">{authenticWonCount}/2</span>
              <span className="stat-ref">
                Lot {metrics.currentLotNumber}/3 · {snapshot.bargeInCount} barge-ins
              </span>
            </div>
          </div>
        </section>

        <div className="workspace-grid">
          <div className="primary-col">
            <section className="panel" aria-label="Active Estate Lot and Hammer Tension">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">
                    Lot #{activeLot.lotNumber}: {activeLot.title}
                  </h2>
                  <p className="panel-sub">
                    {activeLot.year} · {activeLot.medium}
                  </p>
                </div>
                <div className="lot-pill">
                  <Gavel size={16} strokeWidth={1.5} />
                  <span className="mono-figure">{activeLot.code}</span>
                </div>
              </div>

              <div className="catalogue-strip">
                {ESTATE_LOTS.map((lot) => {
                  const res = resolutions.find((r) => r.lotNumber === lot.lotNumber);
                  const isCurrent = lot.lotNumber === activeLot.lotNumber && snapshot.status !== 'ended';
                  const plateClass = res
                    ? res.outcome === 'WON' && !res.authentic
                      ? 'lot-plate lot-plate-forged'
                      : 'lot-plate lot-plate-done'
                    : isCurrent
                      ? 'lot-plate lot-plate-active'
                      : 'lot-plate';
                  return (
                    <div key={lot.lotNumber} className={plateClass}>
                      <div className="lot-plate-top">
                        <span className="mono-meta">{lot.code}</span>
                        <span className="mono-meta">
                          {res
                            ? `${res.outcome} ${formatUsd(res.finalBid)}`
                            : isCurrent
                              ? 'On rostrum'
                              : `Open ${formatUsd(lot.openingBid)}`}
                        </span>
                      </div>
                      <p className="lot-plate-title">{lot.title}</p>
                      <span className="lot-plate-meta">{lot.rivalSyndicate}</span>
                    </div>
                  );
                })}
              </div>

              <div className="meter-grid">
                <HammerMeterSvg metrics={metrics} activeLot={activeLot} />

                <div className="dossier-col">
                  <div className="dossier-row">
                    <span className="dossier-label">Floor Competitor</span>
                    <p className="dossier-text">
                      {activeLot.rivalSyndicate}
                      {metrics.rivalBluffExposed ? ' · Bluff challenged' : ' · Active paddle'}
                    </p>
                  </div>

                  <div className="dossier-row">
                    <span className="dossier-label">Appraisal &amp; Reserve</span>
                    <p className="dossier-text">
                      Opening {formatUsd(activeLot.openingBid)} · House reserve {formatUsd(activeLot.reservePrice)}
                    </p>
                  </div>

                  {snapshot.revealedClues.length === 0 ? (
                    <div className="dossier-row">
                      <span className="dossier-label">Provenance Docket</span>
                      <p className="dossier-text">
                        No UV or loupe inspection yet. Press Paddle 3 or ask Julian Sterling to verify authenticity.
                      </p>
                    </div>
                  ) : (
                    snapshot.revealedClues.map((clue, idx) => (
                      <div
                        key={idx}
                        className={`dossier-row ${
                          clue.includes('FORGERY ALERT') ? 'dossier-row-alert' : 'dossier-row-ok'
                        }`}
                      >
                        <span className="dossier-label">Inspection Note #{idx + 1}</span>
                        <p className="dossier-text">{clue}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>

            <section className="panel" aria-label="Rostrum Voice Channel">
              <div className="panel-head">
                <div className="voice-head-left">
                  <Gavel size={16} strokeWidth={1.5} className="muted-icon" />
                  <div>
                    <h2 className="panel-title">Rostrum Voice Channel (ConversationRelay)</h2>
                    <p className="panel-sub">
                      Live caller Line 1 vs Julian Sterling with AbortController gavel barge-in
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={triggerInterrupt}
                  disabled={controlsDisabled}
                  className={`btn-secondary ${isStreaming ? 'btn-barge-ready' : ''}`}
                >
                  <Hand size={16} strokeWidth={1.5} />
                  <span>Interrupt Gavel</span>
                </button>
              </div>

              {endingInfo && (
                <div
                  className={`ending-banner ${
                    snapshot.ending === 'MASTER_COLLECTION' ? 'ending-safe' : 'ending-fail'
                  }`}
                >
                  <div className="ending-top">
                    <strong>{endingInfo.title}</strong>
                    <span className="mono-meta">{snapshot.ending}</span>
                  </div>
                  <p className="ending-body">{endingInfo.summary}</p>
                  {snapshot.endingReason && (
                    <p className="ending-reason">{snapshot.endingReason}</p>
                  )}
                </div>
              )}

              <div ref={transcriptBoxRef} className="transcript-box" aria-live="polite">
                {transcript.length === 0 && !streamingText && (
                  <p className="empty-note">
                    Click Open Line 1 to connect to Julian Sterling at Sterling &amp; Vance Auction Hall.
                  </p>
                )}

                {transcript.map((entry) => (
                  <div
                    key={entry.id}
                    className={`tr-row ${entry.speaker === 'bidder' ? 'tr-bidder' : ''} ${
                      entry.interrupted ? 'tr-interrupted' : ''
                    }`}
                  >
                    <div className="tr-meta">
                      <span className="tr-speaker">
                        {entry.speaker === 'sterling'
                          ? 'Julian Sterling'
                          : entry.speaker === 'bidder'
                            ? 'Line 1 Bidder'
                            : 'Auction Desk'}
                      </span>
                      <span className="mono-meta">{entry.timestamp}</span>
                      {entry.dtmf && <span className="keycap">DTMF {entry.dtmf}</span>}
                      {entry.actionTag && <span className="keycap">{entry.actionTag}</span>}
                    </div>
                    <p className="tr-text">{entry.text}</p>
                  </div>
                ))}

                {streamingText && (
                  <div className="tr-row tr-streaming">
                    <div className="tr-meta">
                      <span className="tr-speaker">Julian Sterling</span>
                      <span className="mono-meta">Speaking live</span>
                    </div>
                    <p className="tr-text">{streamingText}</p>
                  </div>
                )}
              </div>

              <div className="quick-scripts" role="group" aria-label="Quick Bidder Prompts">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={snapshot.status === 'ended'}
                    onClick={() => handleQuickPrompt(item.text)}
                    className="script-chip"
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="voice-form">
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder="Speak or type bid, UV request, or bluff challenge..."
                  aria-label="Bidder voice prompt"
                  disabled={snapshot.status === 'ended'}
                  className="console-input voice-input"
                />
                <div className="voice-actions">
                  {micSupported && (
                    <button
                      type="button"
                      onClick={toggleMic}
                      disabled={snapshot.status === 'ended'}
                      className="btn-secondary icon-btn"
                      aria-label={micEnabled ? 'Stop microphone' : 'Start microphone'}
                    >
                      {micEnabled ? <Mic size={16} strokeWidth={1.5} /> : <MicOff size={16} strokeWidth={1.5} />}
                      <span>{micEnabled ? 'Mic Live' : 'Mic'}</span>
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={snapshot.status === 'ended' || !promptInput.trim()}
                    className="btn-primary"
                  >
                    <Send size={16} strokeWidth={1.5} />
                    <span>Transmit</span>
                  </button>
                </div>
              </form>
            </section>
          </div>

          <div className="secondary-col">
            <PaddleDtmf
              disabled={controlsDisabled}
              currentBid={metrics.currentBid}
              bankroll={metrics.bankroll}
              inspectionStep={metrics.inspectionStep}
              dtmfHistory={snapshot.dtmfHistory}
              onSendDigit={sendDtmf}
            />

            <WireLedgerPanel
              wireFrames={wireFrames}
              ledgerRecords={ledgerRecords}
              twimlPreview={twimlPreview}
              onOutboundTest={triggerOutboundTest}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
