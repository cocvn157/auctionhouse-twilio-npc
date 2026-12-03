import type { AuctionMetrics, LotDefinition } from '../../shared/protocol.ts';
import { formatUsd } from '../../shared/auctionCatalog.ts';

interface HammerMeterSvgProps {
  metrics: AuctionMetrics;
  activeLot: LotDefinition;
}

export function HammerMeterSvg({ metrics, activeLot }: HammerMeterSvgProps) {
  const clampedTension = Math.max(0, Math.min(100, metrics.hammerTension));
  // Semicircle dial needle from -90 deg (left) to +90 deg (right)
  const angleDeg = -90 + (clampedTension / 100) * 180;
  const provFillWidth = Math.max(8, Math.min(100, metrics.provenanceScore));

  const provTone = metrics.forgeryFlagged
    ? 'fill-crimson'
    : metrics.provenanceScore >= 75
      ? 'fill-emerald'
      : 'fill-brass';

  const stageLabel =
    metrics.hammerStage === 'GOING_TWICE'
      ? 'Going twice'
      : metrics.hammerStage === 'GOING_ONCE'
        ? 'Going once'
        : metrics.hammerStage === 'HAMMER_DOWN'
          ? 'Hammer down'
          : metrics.hammerStage === 'COMPETING'
            ? 'Active floor'
            : 'Opening call';

  return (
    <div className="gauge-frame">
      <svg
        viewBox="0 0 320 184"
        className="gauge-svg"
        role="img"
        aria-label={`Hammer tension ${clampedTension}% (${stageLabel}), provenance score ${metrics.provenanceScore}%`}
      >
        <rect x="0" y="0" width="320" height="184" fill="#FAF7F2" />
        {/* Art-Deco stepped corner rule */}
        <path
          d="M16 24 V16 H24 M296 16 H304 V24 M16 160 V168 H24 M296 168 H304 V160"
          fill="none"
          stroke="rgba(28, 25, 23, 0.22)"
          strokeWidth="1.25"
        />

        {/* Dial arc */}
        <path
          d="M 52 132 A 108 108 0 0 1 268 132"
          fill="none"
          stroke="rgba(28, 25, 23, 0.12)"
          strokeWidth="12"
          strokeLinecap="butt"
        />
        {/* Emerald safe zone (0-45%) */}
        <path
          d="M 52 132 A 108 108 0 0 1 138 26"
          fill="none"
          stroke="#065F46"
          strokeOpacity="0.32"
          strokeWidth="12"
        />
        {/* Brass warning zone (45-75%) */}
        <path
          d="M 138 26 A 108 108 0 0 1 236 56"
          fill="none"
          stroke="#92400E"
          strokeOpacity="0.45"
          strokeWidth="12"
        />
        {/* Crimson hammer zone (75-100%) */}
        <path
          d="M 236 56 A 108 108 0 0 1 268 132"
          fill="none"
          stroke="#991B1B"
          strokeOpacity="0.55"
          strokeWidth="12"
        />

        {/* Tick marks */}
        {[0, 25, 50, 75, 100].map((pct) => {
          const rad = ((-180 + (pct / 100) * 180) * Math.PI) / 180;
          const x1 = 160 + Math.cos(rad) * 94;
          const y1 = 132 + Math.sin(rad) * 94;
          const x2 = 160 + Math.cos(rad) * 116;
          const y2 = 132 + Math.sin(rad) * 116;
          return (
            <line
              key={pct}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#1C1917"
              strokeOpacity="0.45"
              strokeWidth="1.25"
            />
          );
        })}

        {/* Gavel Needle */}
        <g transform={`translate(160 132) rotate(${angleDeg})`}>
          <line
            x1="0"
            y1="8"
            x2="0"
            y2="-92"
            stroke="#1C1917"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <rect x="-7" y="-96" width="14" height="7" rx="2" fill="#92400E" />
          <circle cx="0" cy="0" r="6" fill="#92400E" />
          <circle cx="0" cy="0" r="2.5" fill="#FAF7F2" />
        </g>

        {/* Readout captions */}
        <text
          x="160"
          y="96"
          textAnchor="middle"
          fill="#57534E"
          fontFamily="IBM Plex Mono, monospace"
          fontSize="11"
        >
          {stageLabel}
        </text>
        <text
          x="160"
          y="160"
          textAnchor="middle"
          fill="#1C1917"
          fontFamily="IBM Plex Mono, monospace"
          fontSize="13"
          fontWeight="500"
        >
          {`${activeLot.code} · ${formatUsd(metrics.currentBid)}`}
        </text>
        <text
          x="46"
          y="150"
          textAnchor="middle"
          fill="#78716C"
          fontFamily="IBM Plex Mono, monospace"
          fontSize="10"
        >
          0
        </text>
        <text
          x="274"
          y="150"
          textAnchor="middle"
          fill="#78716C"
          fontFamily="IBM Plex Mono, monospace"
          fontSize="10"
        >
          100
        </text>
      </svg>

      <div className="xray-bar-wrap">
        <div className="xray-bar-meta">
          <span>UV &amp; provenance X-ray ({metrics.inspectionStep}/3)</span>
          <span className="mono-meta">
            {metrics.provenanceScore}% {metrics.forgeryFlagged ? 'Forgery alert' : 'confidence'}
          </span>
        </div>
        <div className="xray-track">
          <div className={`xray-fill ${provTone}`} style={{ width: `${provFillWidth}%` }} />
        </div>
      </div>
    </div>
  );
}
