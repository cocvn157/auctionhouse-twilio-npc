import { useState } from 'react';
import { Code2, FileText, PhoneOutgoing, Terminal } from 'lucide-react';
import type { AuctionLedgerRecord, WireFrameLog } from '../../shared/protocol.ts';

interface WireLedgerPanelProps {
  wireFrames: WireFrameLog[];
  ledgerRecords: AuctionLedgerRecord[];
  twimlPreview: string;
  onOutboundTest: (phone: string) => Promise<string>;
}

type InspectorTab = 'wire' | 'ledger' | 'twiml';

export function WireLedgerPanel({
  wireFrames,
  ledgerRecords,
  twimlPreview,
  onOutboundTest
}: WireLedgerPanelProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('wire');
  const [phoneInput, setPhoneInput] = useState('+15550191928');
  const [outboundNote, setOutboundNote] = useState('');
  const [sending, setSending] = useState(false);

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    try {
      const result = await onOutboundTest(phoneInput);
      setOutboundNote(result);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="panel" aria-label="Wire Inspector and Settlement Ledger">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">Relay Wire &amp; Settlement Ledger</h2>
          <p className="panel-sub">
            Live ConversationRelay WebSocket frames, TwiML handoff, and redacted estate settlements
          </p>
        </div>
      </div>

      <div className="tab-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'wire'}
          onClick={() => setActiveTab('wire')}
          className={`tab-btn ${activeTab === 'wire' ? 'tab-active' : ''}`}
        >
          <Terminal size={16} strokeWidth={1.5} />
          <span>WS Wire ({wireFrames.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ledger'}
          onClick={() => setActiveTab('ledger')}
          className={`tab-btn ${activeTab === 'ledger' ? 'tab-active' : ''}`}
        >
          <FileText size={16} strokeWidth={1.5} />
          <span>Settlement Ledger ({ledgerRecords.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'twiml'}
          onClick={() => setActiveTab('twiml')}
          className={`tab-btn ${activeTab === 'twiml' ? 'tab-active' : ''}`}
        >
          <Code2 size={16} strokeWidth={1.5} />
          <span>TwiML Endpoint</span>
        </button>
      </div>

      {activeTab === 'wire' && (
        <div className="inspector-body">
          {wireFrames.length === 0 ? (
            <p className="empty-note">
              Open Line 1 to inspect real-time ConversationRelay setup, prompt, dtmf, text, and interrupt frames.
            </p>
          ) : (
            wireFrames
              .slice()
              .reverse()
              .slice(0, 32)
              .map((frame) => (
                <div key={frame.id} className="wire-item">
                  <div className="wire-meta">
                    <span className={`wire-dir ${frame.direction === 'in' ? 'dir-in' : 'dir-out'}`}>
                      {frame.direction === 'in' ? 'IN' : 'OUT'}
                    </span>
                    <span className="wire-type">{frame.frameType}</span>
                    <span className="mono-meta">#{frame.seq} · {frame.timestamp}</span>
                  </div>
                  <pre className="wire-json">{JSON.stringify(frame.payload)}</pre>
                </div>
              ))
          )}
        </div>
      )}

      {activeTab === 'ledger' && (
        <div className="inspector-body">
          {ledgerRecords.length === 0 ? (
            <p className="empty-note">
              Settled auctions post redacted handoff summaries to POST /auction-ledger when the gavel closes.
            </p>
          ) : (
            ledgerRecords.map((rec) => (
              <div key={rec.ledgerId} className="ledger-card">
                <div className="ledger-head">
                  <span className="ledger-title">{rec.ledgerId}</span>
                  <span className="mono-meta">{String(rec.settlement.outcome || 'SETTLED')}</span>
                  <span className="mono-meta">{rec.receivedAt.slice(0, 19).replace('T', ' ')}</span>
                </div>
                <p className="ledger-summary">
                  {String(rec.settlement.summary || 'Settlement archived')}
                </p>
                <pre className="wire-json">{JSON.stringify(rec.settlement, null, 2)}</pre>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'twiml' && (
        <div className="inspector-body">
          <pre className="twiml-code">{twimlPreview}</pre>
          <form onSubmit={handleDispatch} className="outbound-form">
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+15550191928"
              aria-label="Destination phone number"
              className="console-input"
            />
            <button type="submit" disabled={sending} className="btn-secondary">
              <PhoneOutgoing size={16} strokeWidth={1.5} />
              <span>Test Outbound Paddle</span>
            </button>
          </form>
          {outboundNote && <p className="outbound-note">{outboundNote}</p>}
        </div>
      )}
    </section>
  );
}
