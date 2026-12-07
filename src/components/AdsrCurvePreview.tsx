import React from 'react';
import { AdsrCurveType } from '../types/dsp';

interface AdsrCurvePreviewProps {
  attackMs: number;
  decayMs: number;
  sustain: number;
  releaseMs: number;
  curve: AdsrCurveType;
  active: boolean;
}

export const AdsrCurvePreview: React.FC<AdsrCurvePreviewProps> = ({
  attackMs,
  decayMs,
  sustain,
  releaseMs,
  curve,
  active,
}) => {
  const w = 180;
  const h = 42;
  const total = Math.max(100, attackMs + decayMs + releaseMs + 300);
  const ax = (attackMs / total) * (w - 16) + 8;
  const dx = ax + (decayMs / total) * (w - 16);
  const sy = h - 6 - (sustain / 100) * (h - 12);
  const sx = dx + (300 / total) * (w - 16);
  const rx = Math.min(w - 6, sx + (releaseMs / total) * (w - 16));
  const bottomY = h - 6;
  const topY = 6;

  let path = `M 6 ${bottomY} L ${ax} ${topY} L ${dx} ${sy} L ${sx} ${sy} L ${rx} ${bottomY}`;

  if (curve === 'exponential') {
    const aCtrlX = (6 + ax) * 0.6;
    const dCtrlX = (ax + dx) * 0.45;
    const rCtrlX = (sx + rx) * 0.45;
    path = `M 6 ${bottomY} Q ${aCtrlX} ${bottomY} ${ax} ${topY} Q ${dCtrlX} ${sy} ${dx} ${sy} L ${sx} ${sy} Q ${rCtrlX} ${bottomY} ${rx} ${bottomY}`;
  } else if (curve === 'logarithmic') {
    const aCtrlX = (6 + ax) * 0.4;
    const dCtrlX = (ax + dx) * 0.55;
    const rCtrlX = (sx + rx) * 0.55;
    path = `M 6 ${bottomY} Q ${aCtrlX} ${topY} ${ax} ${topY} Q ${dCtrlX} ${topY} ${dx} ${sy} L ${sx} ${sy} Q ${rCtrlX} ${sy} ${rx} ${bottomY}`;
  }

  return (
    <div className="rack-screen rounded px-1.5 py-1 w-full">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[36px]">
        <path
          d={`${path} L 6 ${bottomY} Z`}
          fill={active ? 'rgba(6, 182, 212, 0.16)' : 'rgba(100, 116, 139, 0.08)'}
        />
        <path
          d={path}
          fill="none"
          stroke={active ? '#22d3ee' : '#64748b'}
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
