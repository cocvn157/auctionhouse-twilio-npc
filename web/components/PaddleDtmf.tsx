import { Hash } from 'lucide-react';
import { formatUsd } from '../../shared/auctionCatalog.ts';

interface PaddleDtmfProps {
  disabled: boolean;
  currentBid: number;
  bankroll: number;
  inspectionStep: number;
  dtmfHistory: string[];
  onSendDigit: (digit: string) => void;
}

const PADDLE_ACTIONS = [
  {
    digit: '1',
    label: '+$1,000 Paddle Bid',
    detail: 'Raise bid by one standard house increment'
  },
  {
    digit: '2',
    label: '+$5,000 Jump Bid',
    detail: 'Assert credit strength against floor syndicate'
  },
  {
    digit: '3',
    label: 'UV & Provenance Scan',
    detail: 'Inspect blacklight, 10x loupe, or archive seal'
  },
  {
    digit: '9',
    label: 'Withdraw / Pass Lot',
    detail: 'Step back and yield the lot to floor bidders'
  }
];

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

export function PaddleDtmf({
  disabled,
  currentBid,
  bankroll,
  inspectionStep,
  dtmfHistory,
  onSendDigit
}: PaddleDtmfProps) {
  return (
    <section className="panel" aria-label="DTMF Telephone Paddle">
      <div className="panel-head">
        <div className="voice-head-left">
          <Hash size={16} strokeWidth={1.5} className="muted-icon" />
          <div>
            <h2 className="panel-title">Telephone Paddle Keypad (DTMF)</h2>
            <p className="panel-sub">
              Instant touch-tone bidding and UV appraisal commands over ConversationRelay
            </p>
          </div>
        </div>
        <span className="mono-meta">
          Active bid {formatUsd(currentBid)} · Credit {formatUsd(bankroll)}
        </span>
      </div>

      <div className="paddle-commands">
        {PADDLE_ACTIONS.map((action) => {
          const suffix =
            action.digit === '3' ? ` (${inspectionStep}/3)` : '';
          return (
            <button
              key={action.digit}
              type="button"
              disabled={disabled}
              onClick={() => onSendDigit(action.digit)}
              className="paddle-cmd-btn"
            >
              <div className="paddle-cmd-top">
                <span className="keycap">{action.digit}</span>
                <span className="paddle-cmd-label">
                  {action.label}
                  {suffix}
                </span>
              </div>
              <span className="paddle-cmd-detail">{action.detail}</span>
            </button>
          );
        })}
      </div>

      <div className="dtmf-grid" role="group" aria-label="Numeric DTMF Dialer">
        {KEYPAD_DIGITS.map((digit) => {
          const isMapped = ['1', '2', '3', '9'].includes(digit);
          return (
            <button
              key={digit}
              type="button"
              disabled={disabled}
              onClick={() => onSendDigit(digit)}
              className={`dtmf-key ${isMapped ? 'dtmf-key-mapped' : ''}`}
            >
              {digit}
            </button>
          );
        })}
      </div>

      {dtmfHistory.length > 0 && (
        <div className="mono-meta">
          Paddle tones sent: {dtmfHistory.slice(-10).join(' · ')}
        </div>
      )}
    </section>
  );
}
