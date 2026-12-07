import React from 'react';

interface LevelMeterProps {
  levelDb: number;
  peakDb: number;
  reductionDb?: number;
  label?: string;
  heightClass?: string;
  compact?: boolean;
}

const SEGMENTS = 14;

export const LevelMeter: React.FC<LevelMeterProps> = ({
  levelDb,
  peakDb,
  reductionDb,
  label = 'LVL',
  heightClass = 'h-32',
  compact = false,
}) => {
  // Normalize -60..+3 dB -> 0..1
  const norm = Math.max(0, Math.min(1, (levelDb + 60) / 63));
  const peakNorm = Math.max(0, Math.min(1, (peakDb + 60) / 63));
  const litCount = Math.round(norm * SEGMENTS);
  const peakIndex = Math.min(SEGMENTS - 1, Math.floor(peakNorm * SEGMENTS));

  const grSegments = 10;
  const grNorm = reductionDb ? Math.max(0, Math.min(1, reductionDb / 24)) : 0;
  const grLit = Math.round(grNorm * grSegments);

  return (
    <div className="flex flex-col items-center gap-1 select-none shrink-0">
      <div className="flex items-end gap-1">
        {/* Main Signal Level Bar */}
        <div
          className={`flex flex-col-reverse justify-between ${heightClass} ${
            compact ? 'w-2.5' : 'w-3'
          } bg-[#07090d] border border-slate-800 p-0.5 rounded-sm`}
          title={`Level: ${levelDb.toFixed(1)} dB | Peak: ${peakDb.toFixed(1)} dB`}
        >
          {Array.from({ length: SEGMENTS }).map((_, i) => {
            const isLit = i < litCount;
            const isPeak = peakNorm > 0.04 && i === peakIndex;
            let activeColor = 'bg-emerald-400';
            if (i >= SEGMENTS - 2) {
              activeColor = 'bg-rose-500';
            } else if (i >= SEGMENTS - 5) {
              activeColor = 'bg-amber-400';
            }

            return (
              <div
                key={i}
                className={`w-full h-[4px] rounded-[1px] transition-opacity duration-75 ${
                  isLit || isPeak ? activeColor : 'bg-slate-800/70'
                }`}
              />
            );
          })}
        </div>

        {/* Optional Gain Reduction Meter */}
        {reductionDb !== undefined && (
          <div
            className={`flex flex-col justify-between ${heightClass} w-2 bg-[#07090d] border border-slate-800 p-0.5 rounded-sm`}
            title={`Gain Reduction: -${reductionDb.toFixed(1)} dB`}
          >
            {Array.from({ length: grSegments }).map((_, i) => {
              const isLit = i < grLit;
              return (
                <div
                  key={i}
                  className={`w-full h-[5px] rounded-[1px] ${
                    isLit ? 'bg-amber-400' : 'bg-slate-800/70'
                  }`}
                />
              );
            })}
          </div>
        )}
      </div>

      <span className="font-mono-tabular text-[9px] text-slate-400 leading-none">
        {levelDb <= -58 ? '-∞' : `${levelDb > 0 ? '+' : ''}${Math.round(levelDb)}`}
      </span>
      <span className="text-[8px] font-medium tracking-wider uppercase text-slate-500 leading-none">
        {label}
      </span>
    </div>
  );
};
