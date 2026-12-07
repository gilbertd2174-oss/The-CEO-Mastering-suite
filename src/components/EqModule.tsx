import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMidi } from '../context/MidiContext';
import { EQ_FREQUENCIES, EQ_LABELS, SectionMeterData } from '../types/dsp';
import { ModuleFrame } from './ModuleFrame';

interface EqModuleProps {
  on: boolean;
  bypass: boolean;
  bands: number[];
  spectrum: Uint8Array;
  waveform: Float32Array;
  meter: SectionMeterData;
  onTogglePower: () => void;
  onToggleBypass: () => void;
  onChangeBand: (index: number, db: number) => void;
  onResetBands: () => void;
}

interface VerticalEqFaderProps {
  index: number;
  label: string;
  freqHz: number;
  value: number; // -12 to +12 dB
  disabled: boolean;
  onChange: (db: number) => void;
}

const MIN_DB = -12;
const MAX_DB = 12;

const VerticalEqFader: React.FC<VerticalEqFaderProps> = ({
  index,
  label,
  freqHz,
  value,
  disabled,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const { armedControl, mappings, armLearn, registerControl, formatBinding } = useMidi();

  const midiId = `eq.band.${index}`;
  const midiLabel = `EQ ${label} Hz`;
  const isArmed = armedControl?.id === midiId;
  const bindingLabel = formatBinding(mappings[midiId]);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    return registerControl({
      id: midiId,
      label: midiLabel,
      kind: 'continuous',
      min: MIN_DB,
      max: MAX_DB,
      step: 0.5,
      onContinuous: (val) => onChangeRef.current(val),
    });
  }, [midiId, midiLabel, registerControl]);

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const norm = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const rawDb = MIN_DB + norm * (MAX_DB - MIN_DB);
      const snapped = Math.round(rawDb * 2) / 2; // 0.5 dB precision
      onChange(Math.max(MIN_DB, Math.min(MAX_DB, snapped)));
    },
    [onChange]
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      updateFromClientY(e.clientY);
    };
    const onUp = () => {
      setDragging(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, updateFromClientY]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 2 || disabled) return;
    e.preventDefault();
    setDragging(true);
    updateFromClientY(e.clientY);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    armLearn(midiId, midiLabel);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (disabled) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.5 : 1.0;
    const next = value + (e.deltaY < 0 ? step : -step);
    onChange(Math.max(MIN_DB, Math.min(MAX_DB, Math.round(next * 2) / 2)));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(Math.min(MAX_DB, value + 0.5));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(Math.max(MIN_DB, value - 0.5));
    } else if (e.key === '0' || e.key === 'Home') {
      e.preventDefault();
      onChange(0);
    }
  };

  const norm = (value - MIN_DB) / (MAX_DB - MIN_DB); // 0..1
  const thumbPct = norm * 100;
  const isBoost = value > 0;
  const isCut = value < 0;
  const fillBottomPct = isBoost ? 50 : thumbPct;
  const fillHeightPct = Math.abs(thumbPct - 50);

  return (
    <div
      onContextMenu={handleContextMenu}
      className={`flex flex-col items-center select-none ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      {/* Numeric dB Readout */}
      <span
        className={`font-mono-tabular text-[9px] leading-none mb-1.5 font-medium ${
          isBoost
            ? 'text-amber-400'
            : isCut
              ? 'text-cyan-400'
              : 'text-slate-400'
        }`}
      >
        {value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1)}
      </span>

      {/* Precision Fader Track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`EQ ${freqHz} Hz`}
        aria-valuemin={MIN_DB}
        aria-valuemax={MAX_DB}
        aria-valuenow={value}
        onPointerDown={handlePointerDown}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => !disabled && onChange(0)}
        title={`${freqHz} Hz: ${value > 0 ? '+' : ''}${value.toFixed(1)} dB · Right-click for MIDI Learn`}
        className={`relative w-5 h-[108px] flex items-center justify-center rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 group ${
          disabled ? 'cursor-not-allowed' : 'cursor-ns-resize'
        } ${isArmed ? 'ring-2 ring-cyan-400 bg-cyan-500/10' : ''}`}
      >
        {/* Recessed Fader Slot */}
        <div className="relative w-1.5 h-full rounded-full bg-[#06080c] border border-slate-800/90 overflow-hidden shadow-inner">
          {/* 0 dB center detent tick */}
          <div className="absolute left-0 right-0 top-1/2 h-[1px] bg-slate-500/70 z-10" />

          {/* Bi-directional phosphor gain fill */}
          {fillHeightPct > 0 && (
            <div
              className={`absolute left-0 right-0 transition-colors ${
                isBoost
                  ? 'bg-gradient-to-t from-amber-500/70 to-amber-400'
                  : 'bg-gradient-to-b from-cyan-500/70 to-cyan-400'
              }`}
              style={{
                bottom: `${fillBottomPct}%`,
                height: `${fillHeightPct}%`,
              }}
            />
          )}
        </div>

        {/* Horizontal scale tick marks behind thumb */}
        <div className="absolute inset-x-0.5 top-[25%] h-[1px] bg-slate-800 pointer-events-none" />
        <div className="absolute inset-x-0.5 top-[75%] h-[1px] bg-slate-800 pointer-events-none" />

        {/* Machined Fader Cap Thumb */}
        <div
          className={`absolute left-0.5 right-0.5 h-3 -translate-y-1/2 rounded-[2px] border shadow-md flex items-center justify-center pointer-events-none transition-transform duration-75 ${
            dragging
              ? 'scale-105 border-amber-300 bg-gradient-to-b from-slate-200 via-slate-400 to-slate-600'
              : 'border-slate-900 bg-gradient-to-b from-slate-300 via-slate-400 to-slate-600 group-hover:from-slate-200'
          }`}
          style={{
            bottom: `calc(${thumbPct}% - 6px)`,
          }}
        >
          <span
            className={`w-3 h-[1.5px] rounded-full ${
              isBoost
                ? 'bg-amber-600'
                : isCut
                  ? 'bg-cyan-700'
                  : 'bg-slate-900'
            }`}
          />
        </div>
      </div>

      {/* Frequency Band Label */}
      <span className="font-mono-tabular text-[9px] text-slate-300 mt-1.5 leading-none">
        {label}
      </span>
      {(isArmed || bindingLabel) && (
        <span className="font-mono-tabular text-[7.5px] text-cyan-300 mt-0.5 leading-none">
          {isArmed ? 'LRN' : bindingLabel}
        </span>
      )}
    </div>
  );
};

export const EqModule: React.FC<EqModuleProps> = ({
  on,
  bypass,
  bands,
  spectrum,
  waveform,
  meter,
  onTogglePower,
  onToggleBypass,
  onChangeBand,
  onResetBands,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [screenMode, setScreenMode] = useState<'combined' | 'wave'>('combined');
  const active = on && !bypass;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Coordinate reticle
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(0, h * 0.25);
    ctx.lineTo(w, h * 0.25);
    ctx.moveTo(0, h * 0.75);
    ctx.lineTo(w, h * 0.75);
    ctx.stroke();
    ctx.setLineDash([]);

    // 1. Live FFT Spectrum Area (in combined mode)
    if (screenMode === 'combined' && spectrum && spectrum.length > 0) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      const minLog = Math.log10(28);
      const maxLog = Math.log10(18000);
      for (let x = 0; x < w; x += 2) {
        const freq = Math.pow(10, minLog + (x / w) * (maxLog - minLog));
        const bin = Math.min(
          spectrum.length - 1,
          Math.max(0, Math.round((freq / 22050) * spectrum.length))
        );
        const val = spectrum[bin] / 255;
        const y = h - val * (h * 0.85);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, active ? 'rgba(6, 182, 212, 0.36)' : 'rgba(100, 116, 139, 0.16)');
      grad.addColorStop(1, 'rgba(6, 182, 212, 0.02)');
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // 2. Live Time-Domain Waveform Trace inside the EQ screen
    if (waveform && waveform.length > 0) {
      ctx.beginPath();
      const step = Math.max(1, Math.floor(waveform.length / w));
      for (let x = 0; x < w; x++) {
        const idx = Math.min(waveform.length - 1, x * step);
        const y = h / 2 - waveform[idx] * (h * (screenMode === 'wave' ? 0.44 : 0.34));
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = active
        ? screenMode === 'wave'
          ? '#22d3ee'
          : 'rgba(34, 211, 238, 0.72)'
        : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = screenMode === 'wave' ? 1.75 : 1.15;
      ctx.stroke();
    }

    // 3. 12-Band EQ Response Curve
    const pts = bands.map((db, idx) => {
      const x = ((idx + 0.5) / bands.length) * w;
      const y = h / 2 - (db / MAX_DB) * (h * 0.42);
      return { x, y };
    });

    ctx.beginPath();
    ctx.moveTo(0, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(w, pts[pts.length - 1].y);
    ctx.strokeStyle = active ? '#f59e0b' : '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    pts.forEach((p) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = active ? '#fbbf24' : '#94a3b8';
      ctx.fill();
    });
  }, [bands, spectrum, waveform, active, screenMode]);

  return (
    <ModuleFrame
      sectionId="eq"
      title="3. Equalizer"
      subtitle="12-Channel Graphic EQ"
      on={on}
      bypass={bypass}
      onTogglePower={onTogglePower}
      onToggleBypass={onToggleBypass}
      meter={meter}
      meterLabel="EQ"
      accent="cyan"
    >
      <div className="flex flex-col gap-2 w-full">
        {/* Integrated Waveform & EQ Curve Visualization Screen */}
        <div className="rack-screen relative rounded p-1.5">
          <div className="flex items-center justify-between px-0.5 pb-1 text-[9px] font-mono-tabular text-slate-400">
            <span>WAVE + 12-CH CURVE</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setScreenMode((m) => (m === 'combined' ? 'wave' : 'combined'))
                }
                className="text-[9px] text-slate-300 hover:text-cyan-300 cursor-pointer uppercase"
              >
                {screenMode === 'combined' ? 'SPEC+WAVE' : 'WAVE ONLY'}
              </button>
              <button
                type="button"
                onClick={onResetBands}
                disabled={!on}
                className="text-[9px] text-amber-400 hover:text-amber-300 cursor-pointer disabled:opacity-40"
              >
                FLAT
              </button>
            </div>
          </div>
          <canvas
            ref={canvasRef}
            width={300}
            height={68}
            className="w-full h-[68px] block rounded-sm"
          />
        </div>

        {/* 12-Channel Sliding Control Array with dB Scale Rail */}
        <div className="flex items-stretch gap-1 pt-0.5">
          {/* Left dB Scale Reference */}
          <div className="flex flex-col justify-between py-4 pr-0.5 font-mono-tabular text-[8px] text-slate-500 select-none shrink-0 text-right">
            <span>+12</span>
            <span>0</span>
            <span>-12</span>
          </div>

          <div className="grid grid-cols-12 gap-0.5 flex-1 items-end">
            {EQ_FREQUENCIES.map((freq, idx) => (
              <VerticalEqFader
                key={freq}
                index={idx}
                label={EQ_LABELS[idx]}
                freqHz={freq}
                value={bands[idx] ?? 0}
                disabled={!on}
                onChange={(db) => onChangeBand(idx, db)}
              />
            ))}
          </div>
        </div>
      </div>
    </ModuleFrame>
  );
};
