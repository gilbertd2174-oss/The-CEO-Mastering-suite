import React, { useEffect, useRef } from 'react';
import { Power } from 'lucide-react';
import { useMidi } from '../context/MidiContext';
import { LevelMeter } from './LevelMeter';
import { SectionMeterData } from '../types/dsp';

interface ModuleFrameProps {
  sectionId?: string;
  title: string;
  subtitle?: string;
  on: boolean;
  bypass: boolean;
  onTogglePower: () => void;
  onToggleBypass: () => void;
  meter: SectionMeterData;
  meterLabel?: string;
  variant?: 'main' | 'fx';
  accent?: 'amber' | 'cyan';
  children: React.ReactNode;
}

export const ModuleFrame: React.FC<ModuleFrameProps> = ({
  sectionId,
  title,
  subtitle,
  on,
  bypass,
  onTogglePower,
  onToggleBypass,
  meter,
  meterLabel = 'dBFS',
  variant = 'main',
  accent = 'amber',
  children,
}) => {
  const { armedControl, mappings, armLearn, registerControl, formatBinding } = useMidi();

  const resolvedId =
    sectionId ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const powerMidiId = `${resolvedId}.on`;
  const bypassMidiId = `${resolvedId}.bypass`;

  const onTogglePowerRef = useRef(onTogglePower);
  onTogglePowerRef.current = onTogglePower;
  const onToggleBypassRef = useRef(onToggleBypass);
  onToggleBypassRef.current = onToggleBypass;

  useEffect(() => {
    const unregPower = registerControl({
      id: powerMidiId,
      label: `${title} Power`,
      kind: 'toggle',
      onToggle: () => onTogglePowerRef.current(),
    });
    const unregBypass = registerControl({
      id: bypassMidiId,
      label: `${title} Bypass`,
      kind: 'toggle',
      onToggle: () => onToggleBypassRef.current(),
    });
    return () => {
      unregPower();
      unregBypass();
    };
  }, [powerMidiId, bypassMidiId, title, registerControl]);

  const powerArmed = armedControl?.id === powerMidiId;
  const bypassArmed = armedControl?.id === bypassMidiId;
  const powerBinding = formatBinding(mappings[powerMidiId]);
  const bypassBinding = formatBinding(mappings[bypassMidiId]);

  return (
    <section
      className={`relative flex flex-col justify-between rounded-lg p-3 transition-colors duration-150 ${
        variant === 'main' ? 'rack-chassis min-h-[290px]' : 'rack-chassis-fx min-h-[235px]'
      }`}
    >
      {/* Module Top Header: Title + ON/OFF & BYPASS buttons */}
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-800/90">
        <div className="min-w-0">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-slate-100 truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-[10px] text-slate-400 truncate leading-tight mt-0.5">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePower}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              armLearn(powerMidiId, `${title} Power`);
            }}
            aria-pressed={on}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono-tabular font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              powerArmed
                ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400 ring-1 ring-cyan-400'
                : on
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/25'
                  : 'bg-slate-900 text-slate-500 border-slate-700 hover:text-slate-300'
            }`}
            title={`${on ? 'Power Off Module' : 'Power On Module'} · Right-click for MIDI Learn${powerBinding ? ` (${powerBinding})` : ''}`}
          >
            <Power className="w-2.5 h-2.5" />
            <span>{powerArmed ? 'LRN' : on ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleBypass}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              armLearn(bypassMidiId, `${title} Bypass`);
            }}
            aria-pressed={bypass}
            className={`px-2 py-1 rounded text-[10px] font-mono-tabular font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              bypassArmed
                ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400 ring-1 ring-cyan-400'
                : bypass
                  ? 'bg-amber-500/20 text-amber-300 border-amber-400/60 hover:bg-amber-500/30'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title={`${bypass ? 'Engage Processing' : 'Bypass Module'} · Right-click for MIDI Learn${bypassBinding ? ` (${bypassBinding})` : ''}`}
          >
            {bypassArmed ? 'LRN' : 'BYP'}
          </button>
        </div>
      </div>

      {/* Module Body + Section Meter */}
      <div
        className={`flex-1 flex items-center justify-between gap-2.5 pt-2.5 transition-opacity duration-150 ${
          !on ? 'opacity-40' : bypass ? 'opacity-65' : 'opacity-100'
        }`}
      >
        <div className="flex-1 h-full flex flex-col justify-center min-w-0">
          {children}
        </div>

        <LevelMeter
          levelDb={meter.levelDb}
          peakDb={meter.peakDb}
          reductionDb={meter.reductionDb}
          label={meterLabel}
          heightClass={variant === 'main' ? 'h-40' : 'h-32'}
          compact={variant === 'fx'}
        />
      </div>
    </section>
  );
};
