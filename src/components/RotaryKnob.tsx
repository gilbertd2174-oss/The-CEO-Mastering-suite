import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useMidi } from '../context/MidiContext';

interface RotaryKnobProps {
  label: string;
  midiId?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  accent?: 'amber' | 'cyan' | 'emerald' | 'rose' | 'orange' | 'violet' | 'blue';
  logarithmic?: boolean;
  disabled?: boolean;
  formatValue?: (val: number) => string;
  onChange: (val: number) => void;
}

const ACCENT_COLORS = {
  amber: {
    stroke: '#f59e0b',
    text: 'text-amber-300',
    capLight: '#e09a24',
    capMid: '#b4690e',
    capDark: '#6b3b06',
    capEdge: '#f6c453',
  },
  cyan: {
    stroke: '#22d3ee',
    text: 'text-cyan-300',
    capLight: '#1393a8',
    capMid: '#0b6878',
    capDark: '#063d47',
    capEdge: '#38bdd4',
  },
  emerald: {
    stroke: '#10b981',
    text: 'text-emerald-300',
    capLight: '#1c9648',
    capMid: '#126e33',
    capDark: '#0a401d',
    capEdge: '#35bd65',
  },
  rose: {
    stroke: '#ef4444',
    text: 'text-red-300',
    capLight: '#d12424',
    capMid: '#9e1515',
    capDark: '#5c0909',
    capEdge: '#f05252',
  },
  orange: {
    stroke: '#f97316',
    text: 'text-orange-300',
    capLight: '#ea6c15',
    capMid: '#bd4e09',
    capDark: '#6e2a04',
    capEdge: '#fb923c',
  },
  violet: {
    stroke: '#a78bfa',
    text: 'text-violet-300',
    capLight: '#8558e0',
    capMid: '#5f37b3',
    capDark: '#361c6e',
    capEdge: '#a985f2',
  },
  blue: {
    stroke: '#3b82f6',
    text: 'text-blue-300',
    capLight: '#256ae0',
    capMid: '#1748a3',
    capDark: '#0c2961',
    capEdge: '#6098f5',
  },
};

const SIZE_MAP = {
  sm: 44,
  md: 60,
  lg: 72,
  xl: 104,
};

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  midiId,
  value,
  min,
  max,
  step = 0.1,
  defaultValue,
  unit = '',
  size = 'lg',
  accent = 'amber',
  logarithmic = false,
  disabled = false,
  formatValue,
  onChange,
}) => {
  const capGradId = useId();
  const skirtGradId = useId();
  const shadowId = useId();
  const { armedControl, mappings, armLearn, registerControl, formatBinding } = useMidi();
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ y: number; startNorm: number } | null>(null);
  const px = SIZE_MAP[size];
  const color = ACCENT_COLORS[accent];

  const resolvedMidiId = midiId ?? `knob.${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const isArmed = armedControl?.id === resolvedMidiId;
  const bindingLabel = formatBinding(mappings[resolvedMidiId]);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    return registerControl({
      id: resolvedMidiId,
      label,
      kind: 'continuous',
      min,
      max,
      step,
      logarithmic,
      onContinuous: (val) => onChangeRef.current(val),
    });
  }, [resolvedMidiId, label, min, max, step, logarithmic, registerControl]);

  const valueToNorm = useCallback(
    (val: number): number => {
      const clamped = Math.max(min, Math.min(max, val));
      if (logarithmic && min > 0) {
        return Math.log(clamped / min) / Math.log(max / min);
      }
      return (clamped - min) / (max - min);
    },
    [min, max, logarithmic]
  );

  const normToValue = useCallback(
    (norm: number): number => {
      const n = Math.max(0, Math.min(1, norm));
      let raw: number;
      if (logarithmic && min > 0) {
        raw = min * Math.pow(max / min, n);
      } else {
        raw = min + n * (max - min);
      }
      const stepped = Math.round(raw / step) * step;
      return Number(Math.max(min, Math.min(max, stepped)).toFixed(4));
    },
    [min, max, step, logarithmic]
  );

  const norm = valueToNorm(value);
  const startAngle = -135;
  const endAngle = 135;
  const currentAngle = startAngle + norm * (endAngle - startAngle);

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const dy = dragStartRef.current.y - e.clientY;
      const sensitivity = e.shiftKey ? 450 : 170;
      const nextNorm = Math.max(0, Math.min(1, dragStartRef.current.startNorm + dy / sensitivity));
      onChange(normToValue(nextNorm));
    };
    const handleUp = () => {
      setDragging(false);
      dragStartRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragging, normToValue, onChange]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 2 || disabled) return;
    e.preventDefault();
    setDragging(true);
    dragStartRef.current = { y: e.clientY, startNorm: norm };
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    armLearn(resolvedMidiId, label);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (disabled) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.03 : -0.03;
    onChange(normToValue(norm + delta));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(normToValue(norm + 0.025));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(normToValue(norm - 0.025));
    }
  };

  const handleDoubleClick = () => {
    if (disabled || defaultValue === undefined) return;
    onChange(defaultValue);
  };

  const center = px / 2;
  const tickR1 = px * 0.43;
  const tickR2 = px * 0.47;
  const skirtR = px * 0.38;
  const collarR = px * 0.305;
  const capR = px * 0.275;

  const displayText = formatValue
    ? formatValue(value)
    : Math.abs(value) >= 100
      ? Math.round(value).toString()
      : Number.isInteger(step)
        ? Math.round(value).toString()
        : value.toFixed(1);

  return (
    <div
      onContextMenu={handleContextMenu}
      className={`relative flex flex-col items-center select-none ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={handlePointerDown}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onDoubleClick={handleDoubleClick}
        title={`${label}: ${displayText}${unit ? ' ' + unit : ''} · Right-click for MIDI Learn`}
        className={`relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          disabled ? 'cursor-not-allowed' : 'cursor-ns-resize'
        } ${isArmed ? 'ring-2 ring-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.55)]' : ''}`}
        style={{ width: px, height: px }}
      >
        <svg width={px} height={px} viewBox={`0 0 ${px} ${px}`} className="overflow-visible">
          <defs>
            {/* Vintage hardware drop shadow */}
            <filter id={shadowId} x="-30%" y="-20%" width="160%" height="170%">
              <feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="#000000" floodOpacity="0.85" />
            </filter>

            {/* Black fluted outer skirt gradient */}
            <linearGradient id={skirtGradId} x1="20%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#353840" />
              <stop offset="45%" stopColor="#191b20" />
              <stop offset="100%" stopColor="#090a0d" />
            </linearGradient>

            {/* Colored glossy vintage cap gradient */}
            <radialGradient id={capGradId} cx="36%" cy="28%" r="72%">
              <stop offset="0%" stopColor={color.capLight} />
              <stop offset="58%" stopColor={color.capMid} />
              <stop offset="100%" stopColor={color.capDark} />
            </radialGradient>
          </defs>

          {/* Calibrated Faceplate Tick Marks (-135° to +135°) */}
          {Array.from({ length: 11 }).map((_, idx) => {
            const tickNorm = idx / 10;
            const deg = startAngle + tickNorm * (endAngle - startAngle) - 90;
            const rad = (deg * Math.PI) / 180;
            const isMajor = idx === 0 || idx === 5 || idx === 10;
            const isLit = tickNorm <= norm;
            return (
              <line
                key={idx}
                x1={center + tickR1 * Math.cos(rad)}
                y1={center + tickR1 * Math.sin(rad)}
                x2={center + (isMajor ? tickR2 + 1.5 : tickR2) * Math.cos(rad)}
                y2={center + (isMajor ? tickR2 + 1.5 : tickR2) * Math.sin(rad)}
                stroke={isLit ? color.stroke : '#94a3b8'}
                strokeOpacity={isLit ? 0.95 : 0.45}
                strokeWidth={isMajor ? 1.6 : 1.1}
                strokeLinecap="round"
              />
            );
          })}

          {/* Outer Bakelite Fluted Skirt with Drop Shadow */}
          <g filter={`url(#${shadowId})`}>
            <circle
              cx={center}
              cy={center}
              r={skirtR}
              fill={`url(#${skirtGradId})`}
              stroke="#050608"
              strokeWidth="1.2"
            />
          </g>

          {/* Fluted grip notches around the black skirt */}
          {Array.from({ length: 16 }).map((_, idx) => {
            const angle = (idx * 360) / 16 + currentAngle;
            const rad = (angle * Math.PI) / 180;
            return (
              <line
                key={idx}
                x1={center + (skirtR - 3.5) * Math.cos(rad)}
                y1={center + (skirtR - 3.5) * Math.sin(rad)}
                x2={center + (skirtR - 0.8) * Math.cos(rad)}
                y2={center + (skirtR - 0.8) * Math.sin(rad)}
                stroke="rgba(255,255,255,0.14)"
                strokeWidth={size === 'xl' ? 1.8 : 1.2}
                strokeLinecap="round"
              />
            );
          })}

          {/* Brushed Metallic Bezel Collar */}
          <circle
            cx={center}
            cy={center}
            r={collarR}
            fill="#14171d"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="0.9"
          />

          {/* Colored Vintage Insert Cap */}
          <circle
            cx={center}
            cy={center}
            r={capR}
            fill={`url(#${capGradId})`}
            stroke={color.capEdge}
            strokeWidth="0.9"
          />

          {/* Subtle top specular arc on cap */}
          <path
            d={`M ${center - capR * 0.55} ${center - capR * 0.45} A ${capR * 0.72} ${capR * 0.72} 0 0 1 ${center + capR * 0.55} ${center - capR * 0.45}`}
            fill="none"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth={size === 'xl' ? 1.6 : 1.1}
            strokeLinecap="round"
          />

          {/* Crisp White Vintage Indicator Pointer Line */}
          <g transform={`rotate(${currentAngle} ${center} ${center})`}>
            {/* Indicator notch across skirt */}
            <line
              x1={center}
              y1={center - capR}
              x2={center}
              y2={center - skirtR + 1.5}
              stroke="#e2e8f0"
              strokeWidth={size === 'xl' ? 2.6 : 2}
              strokeLinecap="round"
            />
            {/* Bright white pointer on colored cap */}
            <line
              x1={center}
              y1={center - capR * 0.15}
              x2={center}
              y2={center - capR + 1}
              stroke="#ffffff"
              strokeWidth={size === 'xl' ? 2.8 : 2.1}
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>

      <span className="mt-1 text-[10px] font-semibold tracking-wider uppercase text-slate-200 whitespace-nowrap">
        {label}
      </span>
      <span className={`font-mono-tabular text-[11px] font-medium ${color.text} whitespace-nowrap`}>
        {displayText}
        {unit && <span className="text-[9px] text-slate-400 ml-0.5">{unit}</span>}
      </span>
      {(isArmed || bindingLabel) && (
        <span
          className={`font-mono-tabular text-[8px] leading-none mt-0.5 tracking-wider ${
            isArmed ? 'text-cyan-300 font-semibold' : 'text-cyan-400/80'
          }`}
        >
          {isArmed ? 'MIDI LEARN' : bindingLabel}
        </span>
      )}
    </div>
  );
};
