import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Upload,
  Zap,
} from 'lucide-react';
import { ceoAudio } from './audio/ceoAudioEngine';
import { BUILT_IN_SAMPLES } from './audio/sampleLibrary';
import { emitVst3StateToHost } from './audio/vst3Bridge';
import { AdsrCurvePreview } from './components/AdsrCurvePreview';
import { EqModule } from './components/EqModule';
import { MasterWaveOutput } from './components/MasterWaveOutput';
import { MidiHeaderControls } from './components/MidiControls';
import { ModuleFrame } from './components/ModuleFrame';
import { RotaryKnob } from './components/RotaryKnob';
import { SignalArrow } from './components/SignalArrow';
import { Vst3ExportControl } from './components/Vst3ExportModal';
import { VuNeedleMeter } from './components/VuNeedleMeter';
import { MidiProvider, useMidi } from './context/MidiContext';
import {
  AdsrCurveType,
  CeoRackState,
  CeoTelemetry,
  DEFAULT_RACK_STATE,
  FilterMode,
  RACK_PRESETS,
  SectionId,
} from './types/dsp';

const EMPTY_SPECTRUM = new Uint8Array(512);
const EMPTY_WAVE = new Float32Array(1024);

function createInitialTelemetry(): CeoTelemetry {
  const emptyMeter = { levelDb: -60, peakDb: -60, reductionDb: 0, gateOpen: true };
  return {
    meters: {
      input: { ...emptyMeter },
      comp1: { ...emptyMeter },
      eq: { ...emptyMeter },
      amp: { ...emptyMeter },
      exciter: { ...emptyMeter },
      output: { ...emptyMeter },
      adsr: { ...emptyMeter },
      comp2: { ...emptyMeter },
      filter: { ...emptyMeter },
      delay: { ...emptyMeter },
      echo: { ...emptyMeter },
      reverb: { ...emptyMeter },
    },
    ampVuDb: -20,
    eqSpectrum: EMPTY_SPECTRUM,
    eqWaveform: EMPTY_WAVE,
    outputWaveform: EMPTY_WAVE,
    outputPeakDb: -60,
    playbackTime: 0,
    duration: 4,
  };
}

function CeoConsole() {
  const { armedControl, mappings, armLearn, registerControl, formatBinding } = useMidi();
  const [rack, setRack] = useState<CeoRackState>(DEFAULT_RACK_STATE);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(BUILT_IN_SAMPLES[0].id);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string>(RACK_PRESETS[0].id);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(true);
  const [bpm, setBpm] = useState(112);
  const [tempoSync, setTempoSync] = useState(true);
  const [tapFlash, setTapFlash] = useState(false);
  const [telemetry, setTelemetry] = useState<CeoTelemetry>(createInitialTelemetry);
  const [loadError, setLoadError] = useState<string | null>(null);

  const tapTimesRef = useRef<number[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rackRef = useRef<CeoRackState>(rack);
  rackRef.current = rack;

  // Apply DSP changes immediately to Web Audio graph and JUCE VST3 host (if embedded)
  useEffect(() => {
    ceoAudio.applyState(rack);
    emitVst3StateToHost(rack, bpm);
  }, [rack, bpm]);

  // 30-60fps animation loop for meters, VU needle, EQ spectrum, and output wave
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const next = ceoAudio.sampleTelemetry(rackRef.current);
      setTelemetry({
        ...next,
        eqSpectrum: new Uint8Array(next.eqSpectrum),
        eqWaveform: new Float32Array(next.eqWaveform),
        outputWaveform: new Float32Array(next.outputWaveform),
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const togglePower = useCallback((section: SectionId) => {
    setRack((prev) => ({
      ...prev,
      [section]: { ...prev[section], on: !prev[section].on },
    }));
  }, []);

  const toggleBypass = useCallback((section: SectionId) => {
    setRack((prev) => ({
      ...prev,
      [section]: { ...prev[section], bypass: !prev[section].bypass },
    }));
  }, []);

  const updateSection = useCallback(
    <K extends SectionId>(section: K, patch: Partial<CeoRackState[K]>) => {
      setRack((prev) => ({
        ...prev,
        [section]: { ...prev[section], ...patch },
      }));
    },
    []
  );

  const handleSelectBuiltInSample = (id: string) => {
    setLoadError(null);
    setSelectedSampleId(id);
    setUploadedFileName(null);
    ceoAudio.loadBuiltInSample(id);
    ceoAudio.applyState(rackRef.current);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadError(null);
    try {
      await ceoAudio.loadAudioFile(file);
      ceoAudio.applyState(rackRef.current);
      setUploadedFileName(file.name);
      setSelectedSampleId('custom-upload');
    } catch {
      setLoadError('Unsupported audio file format. Try WAV, MP3, or OGG.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePlayPause = useCallback(() => {
    setIsPlaying((prev) => {
      if (prev) {
        ceoAudio.pause();
        return false;
      }
      ceoAudio.ensureContext();
      if (!ceoAudio.getBuffer()) {
        ceoAudio.loadBuiltInSample(
          selectedSampleId === 'custom-upload' ? BUILT_IN_SAMPLES[0].id : selectedSampleId
        );
      }
      ceoAudio.applyState(rackRef.current);
      ceoAudio.setLoop(isLooping);
      ceoAudio.play();
      return true;
    });
  }, [isLooping, selectedSampleId]);

  const handlePlayPauseRef = useRef(handlePlayPause);
  handlePlayPauseRef.current = handlePlayPause;

  useEffect(() => {
    return registerControl({
      id: 'transport.play_pause',
      label: 'Play / Pause',
      kind: 'toggle',
      onToggle: () => handlePlayPauseRef.current(),
    });
  }, [registerControl]);

  const applyTempoBpm = useCallback(
    (nextBpm: number, forceSync = tempoSync) => {
      const clamped = Math.max(40, Math.min(240, Math.round(nextBpm)));
      setBpm(clamped);
      ceoAudio.setPlaybackRate(forceSync ? clamped / 112 : 1.0);
      if (forceSync) {
        const quarterMs = Math.round(60000 / clamped);
        const eighthMs = Math.round(quarterMs / 2);
        setRack((prev) => ({
          ...prev,
          delay: { ...prev.delay, timeMs: Math.max(20, Math.min(1000, eighthMs)) },
          echo: { ...prev.echo, timeMs: Math.max(60, Math.min(1200, quarterMs)) },
          adsr: { ...prev.adsr, cycleMs: Math.max(250, Math.min(4000, quarterMs)) },
        }));
      }
    },
    [tempoSync]
  );

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    setTapFlash(true);
    window.setTimeout(() => setTapFlash(false), 120);

    const recent = tapTimesRef.current.filter((t) => now - t < 2200);
    recent.push(now);
    tapTimesRef.current = recent.slice(-6);

    if (recent.length >= 2) {
      let totalDiff = 0;
      for (let i = 1; i < recent.length; i++) {
        totalDiff += recent[i] - recent[i - 1];
      }
      const avgMs = totalDiff / (recent.length - 1);
      if (avgMs > 0) {
        applyTempoBpm(60000 / avgMs);
      }
    }
  }, [applyTempoBpm]);

  const handleTapTempoRef = useRef(handleTapTempo);
  handleTapTempoRef.current = handleTapTempo;

  useEffect(() => {
    return registerControl({
      id: 'transport.tap_tempo',
      label: 'Tap Tempo',
      kind: 'toggle',
      onToggle: () => handleTapTempoRef.current(),
    });
  }, [registerControl]);

  useEffect(() => {
    ceoAudio.setPlaybackRate(tempoSync ? bpm / 112 : 1.0);
  }, [bpm, tempoSync]);

  const handleToggleLoop = () => {
    const next = !isLooping;
    setIsLooping(next);
    ceoAudio.setLoop(next);
  };

  const handleSelectPreset = (presetId: string) => {
    const found = RACK_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(presetId);
    setRack(JSON.parse(JSON.stringify(found.state)) as CeoRackState);
  };

  const handleResetAll = () => {
    setActivePresetId(RACK_PRESETS[0].id);
    setBpm(112);
    setTempoSync(true);
    ceoAudio.setPlaybackRate(1.0);
    setRack(JSON.parse(JSON.stringify(DEFAULT_RACK_STATE)) as CeoRackState);
  };

  const isFlowActive = (id: SectionId) => rack[id].on;
  const playMidiArmed = armedControl?.id === 'transport.play_pause';
  const playMidiLabel = formatBinding(mappings['transport.play_pause']);
  const tempoMidiArmed = armedControl?.id === 'transport.tap_tempo';
  const tempoMidiLabel = formatBinding(mappings['transport.tap_tempo']);

  return (
    <div className="min-h-screen bg-[#24272D] text-slate-100 flex flex-col">
      {/* Studio Master Console Header & Sample Transport */}
      <header className="border-b border-white/25 bg-[#1A1C21] px-4 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
          {/* Brand Title */}
          <div className="flex items-center gap-3.5 shrink-0">
            <div className="w-11 h-11 rounded-md bg-amber-500/15 border border-amber-500/60 flex items-center justify-center font-display font-bold text-amber-400 text-lg tracking-wider shadow-inner">
              CEO
            </div>
            <div>
              <h1 className="font-display text-3xl font-bold tracking-[0.14em] uppercase text-slate-50 leading-none">
                The <span className="text-amber-400">CEO</span>
              </h1>
              <p className="text-[11px] font-medium tracking-wide text-slate-400 leading-none mt-1">
                Compression Equalizing Operations
              </p>
            </div>
          </div>

          {/* Sample Input + Play/Pause + Loop */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-[#090b10] border border-slate-800 rounded-md px-2 py-1">
              <label
                htmlFor="sample-select"
                className="text-[10px] font-mono-tabular uppercase text-slate-400 whitespace-nowrap"
              >
                Sample Input
              </label>
              <select
                id="sample-select"
                value={selectedSampleId}
                onChange={(e) => {
                  if (e.target.value !== 'custom-upload') {
                    handleSelectBuiltInSample(e.target.value);
                  }
                }}
                className="bg-slate-900 text-slate-100 text-xs rounded px-2 py-1 border border-slate-700 focus:outline-none focus:ring-1 focus:ring-amber-400"
              >
                {BUILT_IN_SAMPLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                {uploadedFileName && (
                  <option value="custom-upload">{uploadedFileName}</option>
                )}
              </select>

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Load WAV, MP3, or OGG sample file"
              >
                <Upload className="w-3.5 h-3.5 text-cyan-400" />
                <span>Load File</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handlePlayPause}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                armLearn('transport.play_pause', 'Play / Pause');
              }}
              title={`Play / Pause · Right-click for MIDI Learn${playMidiLabel ? ` (${playMidiLabel})` : ''}`}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                playMidiArmed
                  ? 'bg-cyan-500/30 text-cyan-100 border-cyan-400 ring-2 ring-cyan-400'
                  : isPlaying
                    ? 'bg-amber-500 text-slate-950 border-amber-400 hover:bg-amber-400'
                    : 'bg-cyan-500/20 text-cyan-200 border-cyan-500/60 hover:bg-cyan-500/30'
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span>{playMidiArmed ? 'MIDI Learn...' : 'Pause'}</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{playMidiArmed ? 'MIDI Learn...' : 'Play Sample'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleLoop}
              aria-pressed={isLooping}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isLooping
                  ? 'bg-slate-800 text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
              title="Toggle Loop Playback"
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>Loop</span>
            </button>

            {/* Tempo Knob + Tap & Sync Group */}
            <div className="inline-flex items-center gap-2 bg-[#090b10] border border-slate-700 rounded-md px-2.5 py-1 shrink-0">
              <RotaryKnob
                midiId="transport.tempo"
                label="Tempo"
                value={bpm}
                min={40}
                max={240}
                step={1}
                defaultValue={112}
                unit="BPM"
                size="sm"
                accent="amber"
                onChange={(v) => applyTempoBpm(v)}
              />

              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  onClick={handleTapTempo}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    armLearn('transport.tap_tempo', 'Tap Tempo');
                  }}
                  title={`Tap repeatedly to set BPM · Right-click for MIDI Learn${tempoMidiLabel ? ` (${tempoMidiLabel})` : ''}`}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    tempoMidiArmed
                      ? 'bg-cyan-500/30 text-cyan-100 ring-1 ring-cyan-400'
                      : tapFlash
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-amber-300'
                  }`}
                >
                  <Activity className="w-3 h-3" />
                  <span>{tempoMidiArmed ? 'LRN' : 'TAP'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !tempoSync;
                    setTempoSync(next);
                    applyTempoBpm(bpm, next);
                  }}
                  aria-pressed={tempoSync}
                  title="Sync Sample Speed, Delay, Echo, and ADSR Cycle to Tempo"
                  className={`px-2 py-1 rounded text-[10px] font-mono-tabular font-semibold transition-colors cursor-pointer ${
                    tempoSync
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'bg-slate-900 text-slate-500 hover:text-slate-300 border border-slate-800'
                  }`}
                >
                  SYNC
                </button>
              </div>
            </div>
          </div>

          {/* Sample Wave Output Oscilloscope */}
          <MasterWaveOutput
            waveform={telemetry.outputWaveform}
            peakDb={telemetry.outputPeakDb}
            isPlaying={isPlaying}
            playbackTime={telemetry.playbackTime}
            duration={telemetry.duration}
          />

          {/* Preset, MIDI & Reset */}
          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Mastering Preset"
              value={activePresetId}
              onChange={(e) => handleSelectPreset(e.target.value)}
              className="bg-slate-900 text-slate-200 text-xs rounded-md px-2.5 py-2 border border-slate-700 focus:outline-none focus:ring-1 focus:ring-amber-400"
            >
              {RACK_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  Preset: {p.name}
                </option>
              ))}
            </select>

            <MidiHeaderControls />

            <Vst3ExportControl rack={rack} bpm={bpm} />

            <button
              type="button"
              onClick={handleResetAll}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Reset All Rack Modules"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {loadError && (
          <div className="max-w-[1600px] mx-auto mt-2 text-xs text-rose-400 font-mono-tabular">
            {loadError}
          </div>
        )}
      </header>

      {/* Main 6-Column Mastering Rack + Separate Effects Row */}
      <main className="flex-1 px-3 py-4 overflow-x-auto">
        <div className="max-w-[1600px] mx-auto min-w-[1260px]">
          {/* TOP ROW: 6 Primary Signal Sections with Signal Flow Arrows */}
          <div className="grid grid-cols-[1fr_28px_1.04fr_28px_1.65fr_28px_1.04fr_28px_1.04fr_28px_1fr] items-stretch gap-y-2">
            {/* 1. INPUT (Big Input Knob on the Left) */}
            <ModuleFrame
              sectionId="input"
              title="1. Input"
              subtitle="Preamp & Stage"
              on={rack.input.on}
              bypass={rack.input.bypass}
              onTogglePower={() => togglePower('input')}
              onToggleBypass={() => toggleBypass('input')}
              meter={telemetry.meters.input}
              meterLabel="IN"
            >
              <div className="flex items-center justify-between gap-2 h-full">
                {/* Big Input Knob anchored Left */}
                <div className="flex flex-col items-center justify-center pl-1">
                  <RotaryKnob
                    midiId="input.gain"
                    label="Input Gain"
                    value={rack.input.gainDb}
                    min={-24}
                    max={24}
                    step={0.5}
                    defaultValue={0}
                    unit="dB"
                    size="xl"
                    accent="rose"
                    disabled={!rack.input.on}
                    onChange={(v) => updateSection('input', { gainDb: v })}
                  />
                </div>

                {/* Secondary Trim Knob */}
                <div className="flex flex-col items-center justify-center">
                  <RotaryKnob
                    midiId="input.trim"
                    label="Trim"
                    value={rack.input.trimDb}
                    min={-12}
                    max={12}
                    step={0.5}
                    defaultValue={0}
                    unit="dB"
                    size="md"
                    accent="amber"
                    disabled={!rack.input.on}
                    onChange={(v) => updateSection('input', { trimDb: v })}
                  />
                </div>
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('input')} />
            </div>

            {/* 2. COMPRESSOR & LIMITER */}
            <ModuleFrame
              sectionId="comp1"
              title="2. Comp & Limiter"
              subtitle="Dynamics + Brickwall"
              on={rack.comp1.on}
              bypass={rack.comp1.bypass}
              onTogglePower={() => togglePower('comp1')}
              onToggleBypass={() => toggleBypass('comp1')}
              meter={telemetry.meters.comp1}
              meterLabel="GR/OUT"
            >
              <div className="grid grid-cols-2 gap-x-2 gap-y-2 place-items-center">
                <RotaryKnob
                  midiId="comp1.threshold"
                  label="Threshold"
                  value={rack.comp1.thresholdDb}
                  min={-50}
                  max={0}
                  step={0.5}
                  defaultValue={-18}
                  unit="dB"
                  size="md"
                  accent="amber"
                  disabled={!rack.comp1.on}
                  onChange={(v) => updateSection('comp1', { thresholdDb: v })}
                />
                <RotaryKnob
                  midiId="comp1.ratio"
                  label="Ratio"
                  value={rack.comp1.ratio}
                  min={1}
                  max={20}
                  step={0.5}
                  defaultValue={4}
                  unit=":1"
                  size="md"
                  accent="orange"
                  disabled={!rack.comp1.on}
                  onChange={(v) => updateSection('comp1', { ratio: v })}
                />
                <RotaryKnob
                  midiId="comp1.limiter"
                  label="Limiter"
                  value={rack.comp1.limiterCeilingDb}
                  min={-12}
                  max={0}
                  step={0.2}
                  defaultValue={-1}
                  unit="dB"
                  size="md"
                  accent="rose"
                  disabled={!rack.comp1.on}
                  onChange={(v) => updateSection('comp1', { limiterCeilingDb: v })}
                />
                <RotaryKnob
                  midiId="comp1.attack"
                  label="Attack"
                  value={rack.comp1.attackMs}
                  min={1}
                  max={100}
                  step={1}
                  defaultValue={12}
                  unit="ms"
                  size="md"
                  accent="cyan"
                  disabled={!rack.comp1.on}
                  onChange={(v) => updateSection('comp1', { attackMs: v })}
                />
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('comp1')} />
            </div>

            {/* 3. EQUALIZER (Reusable 12-Channel EQ Module + Wave Screen) */}
            <EqModule
              on={rack.eq.on}
              bypass={rack.eq.bypass}
              bands={rack.eq.bands}
              spectrum={telemetry.eqSpectrum}
              waveform={telemetry.eqWaveform}
              meter={telemetry.meters.eq}
              onTogglePower={() => togglePower('eq')}
              onToggleBypass={() => toggleBypass('eq')}
              onChangeBand={(idx, db) => {
                const nextBands = [...rack.eq.bands];
                nextBands[idx] = db;
                updateSection('eq', { bands: nextBands });
              }}
              onResetBands={() => updateSection('eq', { bands: new Array(12).fill(0) })}
            />

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('eq')} />
            </div>

            {/* 4. AMPLIFIER (with Analog Needle Detector) */}
            <ModuleFrame
              sectionId="amp"
              title="4. Amplifier"
              subtitle="Tube Stage + VU Needle"
              on={rack.amp.on}
              bypass={rack.amp.bypass}
              onTogglePower={() => togglePower('amp')}
              onToggleBypass={() => toggleBypass('amp')}
              meter={telemetry.meters.amp}
              meterLabel="AMP"
            >
              <div className="flex flex-col justify-between gap-2 h-full">
                <VuNeedleMeter
                  vuDb={telemetry.ampVuDb}
                  active={rack.amp.on && !rack.amp.bypass}
                />
                <div className="flex items-center justify-around gap-1">
                  <RotaryKnob
                    midiId="amp.drive"
                    label="Amp Drive"
                    value={rack.amp.drive}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={26}
                    unit="%"
                    size="md"
                    accent="orange"
                    disabled={!rack.amp.on}
                    onChange={(v) => updateSection('amp', { drive: v })}
                  />
                  <RotaryKnob
                    midiId="amp.bias"
                    label="Tube Bias"
                    value={rack.amp.bias}
                    min={-50}
                    max={50}
                    step={1}
                    defaultValue={8}
                    unit="%"
                    size="md"
                    accent="violet"
                    disabled={!rack.amp.on}
                    onChange={(v) => updateSection('amp', { bias: v })}
                  />
                </div>
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('amp')} />
            </div>

            {/* 5. EXCITER (with Noise Gate) */}
            <ModuleFrame
              sectionId="exciter"
              title="5. Exciter"
              subtitle="Harmonics + Noise Gate"
              on={rack.exciter.on}
              bypass={rack.exciter.bypass}
              onTogglePower={() => togglePower('exciter')}
              onToggleBypass={() => toggleBypass('exciter')}
              meter={telemetry.meters.exciter}
              meterLabel="EXC"
            >
              <div className="flex flex-col justify-between gap-2 h-full">
                {/* Noise Gate Status Bar */}
                <div className="flex items-center justify-between px-2 py-1 rounded bg-[#080b10] border border-slate-800 text-[10px] font-mono-tabular">
                  <span className="text-slate-400">NOISE GATE</span>
                  <span
                    className={
                      !rack.exciter.on || rack.exciter.bypass
                        ? 'text-slate-500'
                        : telemetry.meters.exciter.gateOpen
                          ? 'text-emerald-400 font-semibold'
                          : 'text-rose-400 font-semibold'
                    }
                  >
                    {!rack.exciter.on || rack.exciter.bypass
                      ? 'THRU'
                      : telemetry.meters.exciter.gateOpen
                        ? 'OPEN'
                        : 'CLOSED'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-1 gap-y-2 place-items-center">
                  <RotaryKnob
                    midiId="exciter.harmonics"
                    label="Harmonics"
                    value={rack.exciter.harmonics}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={32}
                    unit="%"
                    size="md"
                    accent="emerald"
                    disabled={!rack.exciter.on}
                    onChange={(v) => updateSection('exciter', { harmonics: v })}
                  />
                  <RotaryKnob
                    midiId="exciter.gate"
                    label="Gate Thr"
                    value={rack.exciter.gateThresholdDb}
                    min={-70}
                    max={-10}
                    step={1}
                    defaultValue={-62}
                    unit="dB"
                    size="md"
                    accent="rose"
                    disabled={!rack.exciter.on}
                    onChange={(v) => updateSection('exciter', { gateThresholdDb: v })}
                  />
                </div>
                <div className="flex justify-center">
                  <RotaryKnob
                    midiId="exciter.freq"
                    label="Exciter Freq"
                    value={rack.exciter.freqHz}
                    min={1500}
                    max={10000}
                    step={50}
                    defaultValue={3800}
                    unit="Hz"
                    size="md"
                    accent="cyan"
                    logarithmic
                    disabled={!rack.exciter.on}
                    onChange={(v) => updateSection('exciter', { freqHz: v })}
                  />
                </div>
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('exciter')} />
            </div>

            {/* 6. OUTPUT (Big Output Knob on the Right) */}
            <ModuleFrame
              sectionId="output"
              title="6. Output"
              subtitle="Master Bus Stage"
              on={rack.output.on}
              bypass={rack.output.bypass}
              onTogglePower={() => togglePower('output')}
              onToggleBypass={() => toggleBypass('output')}
              meter={telemetry.meters.output}
              meterLabel="OUT"
              accent="cyan"
            >
              <div className="flex items-center justify-between gap-2 h-full">
                {/* Secondary Pan Knob on left of Output box */}
                <div className="flex flex-col items-center justify-center">
                  <RotaryKnob
                    midiId="output.pan"
                    label="Balance"
                    value={rack.output.pan}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    size="md"
                    accent="cyan"
                    disabled={!rack.output.on}
                    formatValue={(v) =>
                      v === 0 ? 'C' : v < 0 ? `L${Math.abs(Math.round(v))}` : `R${Math.round(v)}`
                    }
                    onChange={(v) => updateSection('output', { pan: v })}
                  />
                </div>

                {/* Big Output Knob anchored Right */}
                <div className="flex flex-col items-center justify-center pr-1">
                  <RotaryKnob
                    midiId="output.master"
                    label="Output"
                    value={rack.output.masterDb}
                    min={-60}
                    max={12}
                    step={0.5}
                    defaultValue={0}
                    unit="dB"
                    size="xl"
                    accent="blue"
                    disabled={!rack.output.on}
                    onChange={(v) => updateSection('output', { masterDb: v })}
                  />
                </div>
              </div>
            </ModuleFrame>
          </div>

          {/* SIGNAL FLOW INTER-ROW ROUTING ARROWS */}
          <div className="grid grid-cols-[1fr_28px_1.04fr_28px_1.65fr_28px_1.04fr_28px_1.04fr_28px_1fr] items-center my-1.5">
            <SignalArrow direction="down" label="Send FX" active={rack.adsr.on} />
            <div />
            <SignalArrow direction="down" label="Dyn Bus" active={rack.comp2.on} />
            <div />
            <SignalArrow direction="down" label="Tone Bus" active={rack.filter.on} />
            <div />
            <SignalArrow direction="down" label="Time Bus" active={rack.delay.on} />
            <div />
            <SignalArrow direction="down" label="Tape Bus" active={rack.echo.on} />
            <div />
            <SignalArrow direction="up" label="Master Sum" active={rack.reverb.on} />
          </div>

          {/* BOTTOM ROW: Separate Effects Box Below Each Section */}
          <div className="grid grid-cols-[1fr_28px_1.04fr_28px_1.65fr_28px_1.04fr_28px_1.04fr_28px_1fr] items-stretch gap-y-2">
            {/* FX 1 (Below Input): ADSR ENVELOPE */}
            <ModuleFrame
              sectionId="adsr"
              title="FX: ADSR"
              subtitle="Envelope Shaper"
              variant="fx"
              accent="cyan"
              on={rack.adsr.on}
              bypass={rack.adsr.bypass}
              onTogglePower={() => togglePower('adsr')}
              onToggleBypass={() => toggleBypass('adsr')}
              meter={telemetry.meters.adsr}
              meterLabel="ENV"
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <AdsrCurvePreview
                    attackMs={rack.adsr.attackMs}
                    decayMs={rack.adsr.decayMs}
                    sustain={rack.adsr.sustain}
                    releaseMs={rack.adsr.releaseMs}
                    curve={rack.adsr.curve}
                    active={rack.adsr.on && !rack.adsr.bypass}
                  />
                  <button
                    type="button"
                    onClick={() => ceoAudio.triggerAdsr(rack)}
                    disabled={!rack.adsr.on}
                    className="px-2 py-2 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/50 text-cyan-200 text-[10px] font-mono-tabular cursor-pointer shrink-0 disabled:opacity-40"
                    title="Trigger ADSR Envelope Now"
                  >
                    <Zap className="w-3 h-3" />
                  </button>
                </div>

                {/* Envelope Options: Curve Type, Shape Presets & Cycle Rate */}
                <div className="flex items-center justify-between gap-1 bg-[#080b10] p-1 rounded border border-slate-800">
                  <div className="flex items-center gap-0.5">
                    {(['linear', 'exponential', 'logarithmic'] as AdsrCurveType[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateSection('adsr', { curve: c })}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono-tabular uppercase cursor-pointer transition-colors ${
                          rack.adsr.curve === c
                            ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/50'
                            : 'text-slate-400 hover:text-slate-200 border border-transparent'
                        }`}
                        title={`${c} envelope slope`}
                      >
                        {c === 'linear' ? 'LIN' : c === 'exponential' ? 'EXP' : 'LOG'}
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="ADSR Envelope Preset"
                    value=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'pluck') {
                        updateSection('adsr', {
                          attackMs: 8,
                          decayMs: 160,
                          sustain: 18,
                          releaseMs: 120,
                          cycleMs: 500,
                          curve: 'exponential',
                        });
                      } else if (val === 'pad') {
                        updateSection('adsr', {
                          attackMs: 420,
                          decayMs: 650,
                          sustain: 86,
                          releaseMs: 900,
                          cycleMs: 2500,
                          curve: 'logarithmic',
                        });
                      } else if (val === 'punch') {
                        updateSection('adsr', {
                          attackMs: 10,
                          decayMs: 220,
                          sustain: 55,
                          releaseMs: 160,
                          cycleMs: 750,
                          curve: 'exponential',
                        });
                      } else if (val === 'gate') {
                        updateSection('adsr', {
                          attackMs: 5,
                          decayMs: 40,
                          sustain: 100,
                          releaseMs: 45,
                          cycleMs: 500,
                          curve: 'linear',
                        });
                      }
                    }}
                    className="bg-slate-900 text-amber-300 text-[9px] font-mono-tabular rounded px-1 py-0.5 border border-slate-700 focus:outline-none cursor-pointer"
                  >
                    <option value="" disabled>
                      Shape...
                    </option>
                    <option value="pluck">Pluck</option>
                    <option value="pad">Swell Pad</option>
                    <option value="punch">Transient</option>
                    <option value="gate">Hard Gate</option>
                  </select>
                </div>

                <div className="flex items-center justify-between px-1.5 py-0.5 rounded bg-[#080b10] border border-slate-800/80 text-[9px] font-mono-tabular">
                  <span className="text-slate-400">CYCLE</span>
                  <div className="flex items-center gap-1">
                    {[500, 1000, 2000, 4000].map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        onClick={() => updateSection('adsr', { cycleMs: ms })}
                        className={`px-1 py-0.5 rounded cursor-pointer ${
                          rack.adsr.cycleMs === ms
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {ms < 1000 ? `${ms}m` : `${ms / 1000}s`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 place-items-center">
                  <RotaryKnob
                    midiId="adsr.attack"
                    label="Attack"
                    value={rack.adsr.attackMs}
                    min={5}
                    max={800}
                    step={5}
                    defaultValue={35}
                    unit="ms"
                    size="md"
                    accent="cyan"
                    disabled={!rack.adsr.on}
                    onChange={(v) => updateSection('adsr', { attackMs: v })}
                  />
                  <RotaryKnob
                    midiId="adsr.decay"
                    label="Decay"
                    value={rack.adsr.decayMs}
                    min={20}
                    max={1500}
                    step={10}
                    defaultValue={280}
                    unit="ms"
                    size="md"
                    accent="cyan"
                    disabled={!rack.adsr.on}
                    onChange={(v) => updateSection('adsr', { decayMs: v })}
                  />
                  <RotaryKnob
                    midiId="adsr.sustain"
                    label="Sustain"
                    value={rack.adsr.sustain}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={78}
                    unit="%"
                    size="md"
                    accent="amber"
                    disabled={!rack.adsr.on}
                    onChange={(v) => updateSection('adsr', { sustain: v })}
                  />
                  <RotaryKnob
                    midiId="adsr.release"
                    label="Release"
                    value={rack.adsr.releaseMs}
                    min={20}
                    max={2000}
                    step={10}
                    defaultValue={320}
                    unit="ms"
                    size="md"
                    accent="amber"
                    disabled={!rack.adsr.on}
                    onChange={(v) => updateSection('adsr', { releaseMs: v })}
                  />
                </div>
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('adsr')} />
            </div>

            {/* FX 2 (Below Comp & Limiter): SECOND COMPRESSOR */}
            <ModuleFrame
              sectionId="comp2"
              title="FX: Compressor II"
              subtitle="Parallel Bus Glue"
              variant="fx"
              accent="amber"
              on={rack.comp2.on}
              bypass={rack.comp2.bypass}
              onTogglePower={() => togglePower('comp2')}
              onToggleBypass={() => toggleBypass('comp2')}
              meter={telemetry.meters.comp2}
              meterLabel="GR2"
            >
              <div className="grid grid-cols-2 gap-2 place-items-center h-full">
                <RotaryKnob
                  midiId="comp2.threshold"
                  label="Thresh"
                  value={rack.comp2.thresholdDb}
                  min={-45}
                  max={0}
                  step={0.5}
                  defaultValue={-22}
                  unit="dB"
                  size="md"
                  accent="amber"
                  disabled={!rack.comp2.on}
                  onChange={(v) => updateSection('comp2', { thresholdDb: v })}
                />
                <RotaryKnob
                  midiId="comp2.ratio"
                  label="Ratio"
                  value={rack.comp2.ratio}
                  min={1.5}
                  max={12}
                  step={0.5}
                  defaultValue={3}
                  unit=":1"
                  size="md"
                  accent="amber"
                  disabled={!rack.comp2.on}
                  onChange={(v) => updateSection('comp2', { ratio: v })}
                />
                <RotaryKnob
                  midiId="comp2.mix"
                  label="Par Mix"
                  value={rack.comp2.mix}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={45}
                  unit="%"
                  size="md"
                  accent="cyan"
                  disabled={!rack.comp2.on}
                  onChange={(v) => updateSection('comp2', { mix: v })}
                />
                <RotaryKnob
                  midiId="comp2.makeup"
                  label="Makeup"
                  value={rack.comp2.makeupDb}
                  min={0}
                  max={18}
                  step={0.5}
                  defaultValue={3}
                  unit="dB"
                  size="md"
                  accent="emerald"
                  disabled={!rack.comp2.on}
                  onChange={(v) => updateSection('comp2', { makeupDb: v })}
                />
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('comp2')} />
            </div>

            {/* FX 3 (Below Equalizer): RESONANT FILTER */}
            <ModuleFrame
              sectionId="filter"
              title="FX: Filter"
              subtitle="Multi-Mode Resonant"
              variant="fx"
              accent="cyan"
              on={rack.filter.on}
              bypass={rack.filter.bypass}
              onTogglePower={() => togglePower('filter')}
              onToggleBypass={() => toggleBypass('filter')}
              meter={telemetry.meters.filter}
              meterLabel="FLT"
            >
              <div className="flex flex-col justify-between gap-2.5 h-full">
                {/* Filter Mode Selector */}
                <div className="grid grid-cols-4 gap-1 bg-[#080b10] p-1 rounded border border-slate-800">
                  {(['lowpass', 'highpass', 'bandpass', 'notch'] as FilterMode[]).map(
                    (mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateSection('filter', { mode })}
                        className={`py-1 rounded text-[10px] font-mono-tabular uppercase transition-colors cursor-pointer ${
                          rack.filter.mode === mode
                            ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/50'
                            : 'text-slate-400 hover:text-slate-200 border border-transparent'
                        }`}
                      >
                        {mode === 'lowpass'
                          ? 'LPF'
                          : mode === 'highpass'
                            ? 'HPF'
                            : mode === 'bandpass'
                              ? 'BPF'
                              : 'NOTCH'}
                      </button>
                    )
                  )}
                </div>

                <div className="flex items-center justify-around gap-3 py-1">
                  <RotaryKnob
                    midiId="filter.cutoff"
                    label="Cutoff"
                    value={rack.filter.cutoffHz}
                    min={40}
                    max={18000}
                    step={10}
                    defaultValue={14500}
                    unit="Hz"
                    size="lg"
                    accent="cyan"
                    logarithmic
                    disabled={!rack.filter.on}
                    formatValue={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`
                    }
                    onChange={(v) => updateSection('filter', { cutoffHz: v })}
                  />
                  <RotaryKnob
                    midiId="filter.resonance"
                    label="Resonance"
                    value={rack.filter.resonance}
                    min={0.5}
                    max={18}
                    step={0.1}
                    defaultValue={1.4}
                    unit="Q"
                    size="lg"
                    accent="amber"
                    disabled={!rack.filter.on}
                    onChange={(v) => updateSection('filter', { resonance: v })}
                  />
                </div>
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('filter')} />
            </div>

            {/* FX 4 (Below Amplifier): DELAY */}
            <ModuleFrame
              sectionId="delay"
              title="FX: Delay"
              subtitle="Precision Stereo Delay"
              variant="fx"
              accent="amber"
              on={rack.delay.on}
              bypass={rack.delay.bypass}
              onTogglePower={() => togglePower('delay')}
              onToggleBypass={() => toggleBypass('delay')}
              meter={telemetry.meters.delay}
              meterLabel="DLY"
            >
              <div className="flex flex-col justify-between gap-2 h-full">
                <div className="grid grid-cols-2 gap-1.5 place-items-center">
                  <RotaryKnob
                    midiId="delay.time"
                    label="Time"
                    value={rack.delay.timeMs}
                    min={20}
                    max={1000}
                    step={5}
                    defaultValue={280}
                    unit="ms"
                    size="md"
                    accent="amber"
                    disabled={!rack.delay.on}
                    onChange={(v) => updateSection('delay', { timeMs: v })}
                  />
                  <RotaryKnob
                    midiId="delay.feedback"
                    label="Feedback"
                    value={rack.delay.feedback}
                    min={0}
                    max={85}
                    step={1}
                    defaultValue={34}
                    unit="%"
                    size="md"
                    accent="amber"
                    disabled={!rack.delay.on}
                    onChange={(v) => updateSection('delay', { feedback: v })}
                  />
                </div>
                <div className="flex justify-center">
                  <RotaryKnob
                    midiId="delay.mix"
                    label="Delay Mix"
                    value={rack.delay.mix}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={25}
                    unit="%"
                    size="md"
                    accent="cyan"
                    disabled={!rack.delay.on}
                    onChange={(v) => updateSection('delay', { mix: v })}
                  />
                </div>
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('delay')} />
            </div>

            {/* FX 5 (Below Exciter): ECHO */}
            <ModuleFrame
              sectionId="echo"
              title="FX: Echo"
              subtitle="Warm Tape Echo"
              variant="fx"
              accent="amber"
              on={rack.echo.on}
              bypass={rack.echo.bypass}
              onTogglePower={() => togglePower('echo')}
              onToggleBypass={() => toggleBypass('echo')}
              meter={telemetry.meters.echo}
              meterLabel="ECH"
            >
              <div className="grid grid-cols-2 gap-1.5 place-items-center h-full">
                <RotaryKnob
                  midiId="echo.time"
                  label="Echo Time"
                  value={rack.echo.timeMs}
                  min={60}
                  max={1200}
                  step={5}
                  defaultValue={420}
                  unit="ms"
                  size="md"
                  accent="amber"
                  disabled={!rack.echo.on}
                  onChange={(v) => updateSection('echo', { timeMs: v })}
                />
                <RotaryKnob
                  midiId="echo.repeats"
                  label="Repeats"
                  value={rack.echo.repeats}
                  min={0}
                  max={88}
                  step={1}
                  defaultValue={42}
                  unit="%"
                  size="md"
                  accent="amber"
                  disabled={!rack.echo.on}
                  onChange={(v) => updateSection('echo', { repeats: v })}
                />
                <RotaryKnob
                  midiId="echo.tone"
                  label="Tape Tone"
                  value={rack.echo.toneHz}
                  min={800}
                  max={8000}
                  step={50}
                  defaultValue={2800}
                  unit="Hz"
                  size="md"
                  accent="cyan"
                  logarithmic
                  disabled={!rack.echo.on}
                  formatValue={(v) =>
                    v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`
                  }
                  onChange={(v) => updateSection('echo', { toneHz: v })}
                />
                <RotaryKnob
                  midiId="echo.mix"
                  label="Echo Mix"
                  value={rack.echo.mix}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={22}
                  unit="%"
                  size="md"
                  accent="cyan"
                  disabled={!rack.echo.on}
                  onChange={(v) => updateSection('echo', { mix: v })}
                />
              </div>
            </ModuleFrame>

            <div className="flex items-center justify-center">
              <SignalArrow direction="right" active={isFlowActive('echo')} />
            </div>

            {/* FX 6 (Below Output): REVERB */}
            <ModuleFrame
              sectionId="reverb"
              title="FX: Reverb"
              subtitle="Hall Convolution"
              variant="fx"
              accent="cyan"
              on={rack.reverb.on}
              bypass={rack.reverb.bypass}
              onTogglePower={() => togglePower('reverb')}
              onToggleBypass={() => toggleBypass('reverb')}
              meter={telemetry.meters.reverb}
              meterLabel="REV"
            >
              <div className="flex flex-col justify-between gap-2 h-full">
                <div className="grid grid-cols-2 gap-1.5 place-items-center">
                  <RotaryKnob
                    midiId="reverb.size"
                    label="Size"
                    value={rack.reverb.sizeSec}
                    min={0.3}
                    max={4.5}
                    step={0.1}
                    defaultValue={1.6}
                    unit="s"
                    size="md"
                    accent="cyan"
                    disabled={!rack.reverb.on}
                    onChange={(v) => updateSection('reverb', { sizeSec: v })}
                  />
                  <RotaryKnob
                    midiId="reverb.damping"
                    label="Damping"
                    value={rack.reverb.dampingHz}
                    min={1000}
                    max={12000}
                    step={100}
                    defaultValue={5200}
                    unit="Hz"
                    size="md"
                    accent="amber"
                    logarithmic
                    disabled={!rack.reverb.on}
                    formatValue={(v) => `${(v / 1000).toFixed(1)}k`}
                    onChange={(v) => updateSection('reverb', { dampingHz: v })}
                  />
                </div>
                <div className="flex justify-center">
                  <RotaryKnob
                    midiId="reverb.mix"
                    label="Reverb Mix"
                    value={rack.reverb.mix}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={18}
                    unit="%"
                    size="md"
                    accent="cyan"
                    disabled={!rack.reverb.on}
                    onChange={(v) => updateSection('reverb', { mix: v })}
                  />
                </div>
              </div>
            </ModuleFrame>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <MidiProvider>
      <CeoConsole />
    </MidiProvider>
  );
}
