import React, { useId } from 'react';

interface VuNeedleMeterProps {
  vuDb: number; // -20 to +3
  active: boolean;
}

export const VuNeedleMeter: React.FC<VuNeedleMeterProps> = ({ vuDb, active }) => {
  const bgId = useId();
  const bezelId = useId();
  const glassId = useId();

  // Map -20..+3 dB -> -44deg..+44deg
  const clamped = Math.max(-20, Math.min(3, vuDb));
  const norm = (clamped + 20) / 23;
  const angleDeg = -44 + norm * 88;
  const isOverload = clamped >= 0.5;

  const ticks = [
    { db: -20, label: '20' },
    { db: -10, label: '10' },
    { db: -7, label: '7' },
    { db: -5, label: '5' },
    { db: -3, label: '3' },
    { db: -1, label: '1' },
    { db: 0, label: '0' },
    { db: 1, label: '1' },
    { db: 2, label: '2' },
    { db: 3, label: '3' },
  ];

  return (
    <div className="w-full rounded-md bg-gradient-to-b from-[#2a2d34] via-[#17191e] to-[#0d0e12] p-[5px] border border-white/25 shadow-[0_4px_12px_rgba(0,0,0,0.75)]">
      {/* Molded Inner Bezel + Calibration Screw */}
      <div className="relative w-full h-[88px] rounded-[3px] overflow-hidden border border-black/90 shadow-[inset_0_2px_6px_rgba(0,0,0,0.9)]">
        <svg viewBox="0 0 210 104" className="w-full h-full block">
          <defs>
            {/* Warm Vintage Incandescent Backlight */}
            <radialGradient id={bgId} cx="50%" cy="68%" r="72%">
              {active ? (
                <>
                  <stop offset="0%" stopColor="#fde69a" />
                  <stop offset="52%" stopColor="#eab054" />
                  <stop offset="100%" stopColor="#a3621a" />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor="#3b362a" />
                  <stop offset="65%" stopColor="#26231c" />
                  <stop offset="100%" stopColor="#161410" />
                </>
              )}
            </radialGradient>

            {/* Dark Molded Lower Trim */}
            <linearGradient id={bezelId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#262930" />
              <stop offset="100%" stopColor="#0f1115" />
            </linearGradient>

            {/* Glass Reflection Glare */}
            <linearGradient id={glassId} x1="0%" y1="0%" x2="45%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
              <stop offset="45%" stopColor="rgba(255,255,255,0.04)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
          </defs>

          {/* Meter Faceplate */}
          <rect x="0" y="0" width="210" height="86" fill={`url(#${bgId})`} />

          {/* Scale Arc: -20 to 0 (dark ink) */}
          <path
            d="M 28 60 A 90 90 0 0 1 146 27"
            fill="none"
            stroke={active ? '#291c0d' : '#64748b'}
            strokeWidth="1.6"
          />

          {/* Overload Arc: 0 to +3 (crimson red) */}
          <path
            d="M 146 27 A 90 90 0 0 1 182 60"
            fill="none"
            stroke={active ? '#b91c1c' : '#7f1d1d'}
            strokeWidth="3.5"
          />

          {/* Scale Ticks & Numbers */}
          {ticks.map((t) => {
            const tn = (t.db + 20) / 23;
            const deg = -44 + tn * 88 - 90;
            const rad = (deg * Math.PI) / 180;
            const cx = 105;
            const cy = 106;
            const rInner = 79;
            const rOuter = 86;
            const rText = 69;
            const isRed = t.db > 0;
            return (
              <g key={t.db}>
                <line
                  x1={cx + rInner * Math.cos(rad)}
                  y1={cy + rInner * Math.sin(rad)}
                  x2={cx + rOuter * Math.cos(rad)}
                  y2={cy + rOuter * Math.sin(rad)}
                  stroke={
                    isRed
                      ? active
                        ? '#b91c1c'
                        : '#7f1d1d'
                      : active
                        ? '#1f160a'
                        : '#64748b'
                  }
                  strokeWidth={t.db === 0 ? '2' : '1.2'}
                />
                <text
                  x={cx + rText * Math.cos(rad)}
                  y={cy + rText * Math.sin(rad)}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={
                    isRed
                      ? active
                        ? '#b91c1c'
                        : '#7f1d1d'
                      : active
                        ? '#1f160a'
                        : '#94a3b8'
                  }
                  fontSize="8"
                  fontWeight="700"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {t.label}
                </text>
              </g>
            );
          })}

          {/* Vintage VU Left/Right Stamping & Center Emblem */}
          <text
            x="24"
            y="74"
            fill={active ? '#2b1d0c' : '#64748b'}
            fontSize="9"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
          >
            VU
          </text>
          <text
            x="174"
            y="74"
            fill={active ? '#991b1b' : '#64748b'}
            fontSize="9"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
          >
            VU
          </text>
          <rect
            x="96"
            y="53"
            width="18"
            height="14"
            rx="1.5"
            fill="none"
            stroke={active ? '#2b1d0c' : '#475569'}
            strokeWidth="1.2"
          />
          <text
            x="105"
            y="63"
            textAnchor="middle"
            fill={active ? '#2b1d0c' : '#64748b'}
            fontSize="9"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
          >
            C
          </text>

          {/* Needle Shadow & Crisp Dark Needle */}
          <g transform={`rotate(${active ? angleDeg : -44} 105 106)`}>
            <line
              x1="106.5"
              y1="106"
              x2="106.5"
              y2="19"
              stroke="rgba(0,0,0,0.28)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <line
              x1="105"
              y1="106"
              x2="105"
              y2="18"
              stroke={active ? '#181108' : '#64748b'}
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </g>

          {/* Overload Peak Lamp inside corner */}
          <circle
            cx="193"
            cy="14"
            r="4.2"
            fill={active && isOverload ? '#ef4444' : active ? '#5c1818' : '#261416'}
            stroke="#1e1b18"
            strokeWidth="1"
          />

          {/* Glass Sheen Overlay */}
          <polygon points="0,0 145,0 60,86 0,86" fill={`url(#${glassId})`} />

          {/* Bottom Molded Bezel Strip + Slotted Calibration Screw */}
          <rect x="0" y="85" width="210" height="19" fill={`url(#${bezelId})`} />
          <line x1="0" y1="85" x2="210" y2="85" stroke="#3f4451" strokeWidth="1" />
          <circle cx="105" cy="95" r="5" fill="#64748b" stroke="#0f1115" strokeWidth="1.2" />
          <line x1="101.5" y1="95" x2="108.5" y2="95" stroke="#0f1115" strokeWidth="1.3" />
        </svg>
      </div>
    </div>
  );
};
