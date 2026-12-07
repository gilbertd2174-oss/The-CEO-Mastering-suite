import React, { useState } from 'react';
import { Cable, Trash2, X } from 'lucide-react';
import { useMidi } from '../context/MidiContext';

export const MidiHeaderControls: React.FC = () => {
  const {
    supported,
    accessState,
    devices,
    mappings,
    armedControl,
    lastMessageText,
    requestAccess,
    cancelLearn,
    clearMapping,
    clearAllMappings,
    formatBinding,
    simulateMidiCc,
  } = useMidi();

  const [panelOpen, setPanelOpen] = useState(false);
  const [testCc, setTestCc] = useState(74);
  const [testVal, setTestVal] = useState(64);

  const mappedEntries = Object.entries(mappings);
  const existingArmedBinding = armedControl ? mappings[armedControl.id] : undefined;

  return (
    <>
      {/* Header MIDI Button */}
      <button
        type="button"
        onClick={() => setPanelOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          armedControl
            ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400'
            : panelOpen
              ? 'bg-slate-800 text-amber-300 border-amber-500/50'
              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
        }`}
        title="MIDI Devices & Right-Click MIDI Learn Settings"
      >
        <Cable className="w-3.5 h-3.5 text-cyan-400" />
        <span>MIDI</span>
        <span className="font-mono-tabular text-[10px] text-slate-400">
          {devices.length}/{mappedEntries.length}
        </span>
      </button>

      {/* Active MIDI Learn Prompt Bar */}
      {armedControl && (
        <div className="w-full max-w-[1600px] mx-auto mt-2 px-3 py-2 rounded-md bg-cyan-950/50 border border-cyan-500/60 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-mono-tabular">
            <span className="text-cyan-300 font-semibold uppercase">MIDI Learn Armed:</span>
            <span className="text-slate-100 font-semibold">{armedControl.label}</span>
            <span className="text-slate-400">
              — Move a hardware MIDI knob/fader or press a MIDI key to bind
            </span>
          </div>

          <div className="flex items-center gap-2">
            {existingArmedBinding && (
              <button
                type="button"
                onClick={() => clearMapping(armedControl.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-rose-200 text-[11px] font-mono-tabular cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear {formatBinding(existingArmedBinding)}</span>
              </button>
            )}
            <button
              type="button"
              onClick={cancelLearn}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[11px] font-mono-tabular cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Cancel (Esc)</span>
            </button>
          </div>
        </div>
      )}

      {/* Expandable MIDI Device & Mapping Drawer */}
      {panelOpen && (
        <div className="w-full max-w-[1600px] mx-auto mt-2 p-3 rounded-md bg-[#0a0d13] border border-slate-800 flex flex-wrap items-start justify-between gap-4 text-xs">
          {/* Devices & Status */}
          <div className="flex flex-col gap-1.5 min-w-[240px]">
            <div className="flex items-center gap-2">
              <span className="font-display font-bold uppercase tracking-wider text-slate-200">
                Web MIDI Inputs
              </span>
              <span className="font-mono-tabular text-[10px] text-slate-400">
                {!supported
                  ? 'Browser Unsupported'
                  : accessState === 'granted'
                    ? `${devices.length} Connected`
                    : accessState === 'denied'
                      ? 'Permission Denied'
                      : 'Not Initialized'}
              </span>
              {supported && accessState !== 'granted' && (
                <button
                  type="button"
                  onClick={() => void requestAccess()}
                  className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/50 text-cyan-200 text-[10px] cursor-pointer"
                >
                  Connect MIDI
                </button>
              )}
            </div>

            {devices.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                No hardware MIDI controller detected. Connect USB/MIDI gear and right-click any knob, EQ slider, or switch to MIDI Learn.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {devices.map((d) => (
                  <span
                    key={d.id}
                    className="font-mono-tabular text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded"
                  >
                    {d.name}
                  </span>
                ))}
              </div>
            )}

            {lastMessageText && (
              <span className="font-mono-tabular text-[10px] text-amber-400">
                Last MIDI In: {lastMessageText}
              </span>
            )}
          </div>

          {/* Virtual MIDI CC Signal Tester (useful for testing mappings without hardware) */}
          <div className="flex flex-col gap-1.5 bg-[#0e121a] border border-slate-800 rounded p-2">
            <span className="font-mono-tabular text-[10px] uppercase tracking-wider text-slate-400">
              Virtual MIDI CC Test
            </span>
            <div className="flex items-center gap-2">
              <label className="text-[10px] font-mono-tabular text-slate-300">
                CC#
                <input
                  type="number"
                  min={0}
                  max={127}
                  value={testCc}
                  onChange={(e) => setTestCc(Math.max(0, Math.min(127, Number(e.target.value) || 0)))}
                  className="ml-1 w-12 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-cyan-300"
                />
              </label>
              <input
                type="range"
                min={0}
                max={127}
                value={testVal}
                aria-label="Virtual MIDI CC Value"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setTestVal(v);
                  simulateMidiCc(1, testCc, v);
                }}
                className="w-28 accent-cyan-400"
              />
              <span className="font-mono-tabular text-[10px] text-cyan-300 w-7 text-right">
                {testVal}
              </span>
            </div>
          </div>

          {/* Active Mappings List */}
          <div className="flex-1 min-w-[260px] flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="font-display font-bold uppercase tracking-wider text-slate-200">
                Active MIDI Mappings ({mappedEntries.length})
              </span>
              {mappedEntries.length > 0 && (
                <button
                  type="button"
                  onClick={clearAllMappings}
                  className="text-[10px] font-mono-tabular text-rose-400 hover:text-rose-300 cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {mappedEntries.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Right-click any knob, EQ fader, ON/OFF, or BYP button to assign a MIDI CC or Note.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                {mappedEntries.map(([id, binding]) => (
                  <div
                    key={id}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono-tabular text-[10px]"
                  >
                    <span className="text-slate-300">{id}</span>
                    <span className="text-cyan-400">{formatBinding(binding)}</span>
                    <button
                      type="button"
                      onClick={() => clearMapping(id)}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      title={`Remove MIDI mapping for ${id}`}
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
