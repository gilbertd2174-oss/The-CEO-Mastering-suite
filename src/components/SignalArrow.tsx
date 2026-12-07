import React from 'react';

interface SignalArrowProps {
  direction: 'right' | 'down' | 'up';
  active?: boolean;
  label?: string;
}

export const SignalArrow: React.FC<SignalArrowProps> = ({
  direction,
  active = true,
  label,
}) => {
  const strokeColor = active ? '#f59e0b' : '#334155';

  if (direction === 'right') {
    return (
      <div
        className="flex items-center justify-center w-full h-full select-none"
        aria-hidden="true"
      >
        <svg viewBox="0 0 28 20" className="w-7 h-5 overflow-visible">
          <line
            x1="0"
            y1="10"
            x2="20"
            y2="10"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <polygon points="18,5 27,10 18,15" fill={strokeColor} />
        </svg>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col items-center justify-center py-0.5 select-none"
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 24" className="w-5 h-6 overflow-visible">
        {direction === 'down' ? (
          <>
            <line
              x1="10"
              y1="0"
              x2="10"
              y2="16"
              stroke={strokeColor}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <polygon points="5,15 10,23 15,15" fill={strokeColor} />
          </>
        ) : (
          <>
            <line
              x1="10"
              y1="8"
              x2="10"
              y2="24"
              stroke={strokeColor}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <polygon points="5,9 10,1 15,9" fill={strokeColor} />
          </>
        )}
      </svg>
      {label && (
        <span className="font-mono-tabular text-[9px] tracking-wider uppercase text-slate-400 leading-none mt-0.5">
          {label}
        </span>
      )}
    </div>
  );
};
