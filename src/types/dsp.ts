export const EQ_FREQUENCIES = [
  32, 64, 125, 250, 500, 1000, 2000, 4000, 6000, 8000, 12000, 16000,
] as const;

export const EQ_LABELS = [
  '32',
  '64',
  '125',
  '250',
  '500',
  '1K',
  '2K',
  '4K',
  '6K',
  '8K',
  '12K',
  '16K',
] as const;

export type FilterMode = 'lowpass' | 'highpass' | 'bandpass' | 'notch';
export type AdsrCurveType = 'linear' | 'exponential' | 'logarithmic';

export interface ModulePowerState {
  on: boolean;
  bypass: boolean;
}

export interface CeoRackState {
  input: ModulePowerState & {
    gainDb: number; // -24 to +24 dB
    trimDb: number; // -12 to +12 dB
  };
  comp1: ModulePowerState & {
    thresholdDb: number; // -50 to 0 dB
    ratio: number; // 1 to 20
    limiterCeilingDb: number; // -12 to 0 dB
    attackMs: number; // 1 to 100 ms
  };
  eq: ModulePowerState & {
    bands: number[]; // 12 channels, -12 to +12 dB
  };
  amp: ModulePowerState & {
    drive: number; // 0 to 100 %
    bias: number; // -50 to +50 %
    outputTrimDb: number; // -12 to +12 dB
  };
  exciter: ModulePowerState & {
    harmonics: number; // 0 to 100 %
    freqHz: number; // 1500 to 10000 Hz
    gateThresholdDb: number; // -70 to -10 dB
  };
  output: ModulePowerState & {
    masterDb: number; // -60 to +12 dB
    pan: number; // -100 to +100
  };
  adsr: ModulePowerState & {
    attackMs: number; // 5 to 1000 ms
    decayMs: number; // 20 to 1500 ms
    sustain: number; // 0 to 100 %
    releaseMs: number; // 20 to 2000 ms
    cycleMs: number; // 250 to 4000 ms rhythmic re-trigger interval
    curve: AdsrCurveType;
  };
  comp2: ModulePowerState & {
    thresholdDb: number; // -45 to 0 dB
    ratio: number; // 1.5 to 12
    mix: number; // 0 to 100 %
    makeupDb: number; // 0 to +18 dB
  };
  filter: ModulePowerState & {
    mode: FilterMode;
    cutoffHz: number; // 40 to 18000 Hz
    resonance: number; // 0.5 to 18 Q
  };
  delay: ModulePowerState & {
    timeMs: number; // 20 to 1000 ms
    feedback: number; // 0 to 85 %
    mix: number; // 0 to 100 %
  };
  echo: ModulePowerState & {
    timeMs: number; // 60 to 1200 ms
    repeats: number; // 0 to 88 %
    toneHz: number; // 800 to 8000 Hz
    mix: number; // 0 to 100 %
  };
  reverb: ModulePowerState & {
    sizeSec: number; // 0.3 to 4.5 s
    dampingHz: number; // 1000 to 12000 Hz
    mix: number; // 0 to 100 %
  };
}

export type SectionId = keyof CeoRackState;

export interface SectionMeterData {
  levelDb: number; // -60 to 0+
  peakDb: number;
  reductionDb?: number;
  gateOpen?: boolean;
}

export interface CeoTelemetry {
  meters: Record<SectionId, SectionMeterData>;
  ampVuDb: number; // Smoothed VU ballistic value (-20 to +3 dB)
  eqSpectrum: Uint8Array;
  eqWaveform: Float32Array;
  outputWaveform: Float32Array;
  outputPeakDb: number;
  playbackTime: number;
  duration: number;
}

export const DEFAULT_RACK_STATE: CeoRackState = {
  input: { on: true, bypass: false, gainDb: 0, trimDb: 0 },
  comp1: {
    on: true,
    bypass: false,
    thresholdDb: -18,
    ratio: 4,
    limiterCeilingDb: -1.0,
    attackMs: 12,
  },
  eq: {
    on: true,
    bypass: false,
    bands: [1.5, 2.0, 0.5, -1.0, -0.5, 0, 1.0, 2.0, 1.5, 1.0, 2.0, 1.5],
  },
  amp: { on: true, bypass: false, drive: 26, bias: 8, outputTrimDb: 0 },
  exciter: {
    on: true,
    bypass: false,
    harmonics: 32,
    freqHz: 3800,
    gateThresholdDb: -62,
  },
  output: { on: true, bypass: false, masterDb: 0, pan: 0 },
  adsr: {
    on: false,
    bypass: false,
    attackMs: 35,
    decayMs: 280,
    sustain: 78,
    releaseMs: 320,
    cycleMs: 1000,
    curve: 'exponential',
  },
  comp2: {
    on: true,
    bypass: false,
    thresholdDb: -22,
    ratio: 3.0,
    mix: 45,
    makeupDb: 3.0,
  },
  filter: {
    on: false,
    bypass: false,
    mode: 'lowpass',
    cutoffHz: 14500,
    resonance: 1.4,
  },
  delay: {
    on: false,
    bypass: false,
    timeMs: 280,
    feedback: 34,
    mix: 25,
  },
  echo: {
    on: false,
    bypass: false,
    timeMs: 420,
    repeats: 42,
    toneHz: 2800,
    mix: 22,
  },
  reverb: {
    on: true,
    bypass: false,
    sizeSec: 1.6,
    dampingHz: 5200,
    mix: 18,
  },
};

export interface RackPreset {
  id: string;
  name: string;
  state: CeoRackState;
}

export const RACK_PRESETS: RackPreset[] = [
  {
    id: 'mastering-warmth',
    name: 'Mastering Warmth',
    state: DEFAULT_RACK_STATE,
  },
  {
    id: 'broadcast-punch',
    name: 'Broadcast Punch',
    state: {
      ...DEFAULT_RACK_STATE,
      input: { on: true, bypass: false, gainDb: 3.5, trimDb: 0 },
      comp1: { on: true, bypass: false, thresholdDb: -24, ratio: 6.5, limiterCeilingDb: -0.5, attackMs: 6 },
      eq: { on: true, bypass: false, bands: [2.5, 3.0, 1.0, -2.0, -1.5, 0.5, 2.5, 3.5, 2.5, 2.0, 3.0, 2.0] },
      amp: { on: true, bypass: false, drive: 44, bias: 14, outputTrimDb: -1.5 },
      exciter: { on: true, bypass: false, harmonics: 48, freqHz: 4200, gateThresholdDb: -56 },
      comp2: { on: true, bypass: false, thresholdDb: -26, ratio: 4.5, mix: 65, makeupDb: 4.5 },
      reverb: { on: true, bypass: false, sizeSec: 1.1, dampingHz: 4800, mix: 12 },
    },
  },
  {
    id: 'dub-space',
    name: 'Analog Dub Space',
    state: {
      ...DEFAULT_RACK_STATE,
      eq: { on: true, bypass: false, bands: [3.5, 3.0, 1.5, 0, -1.0, -1.0, 0.5, 1.5, 1.0, 0.5, 1.5, 1.0] },
      amp: { on: true, bypass: false, drive: 38, bias: -12, outputTrimDb: 0 },
      filter: { on: true, bypass: false, mode: 'lowpass', cutoffHz: 4600, resonance: 3.2 },
      delay: { on: true, bypass: false, timeMs: 375, feedback: 48, mix: 36 },
      echo: { on: true, bypass: false, timeMs: 500, repeats: 55, toneHz: 2100, mix: 34 },
      reverb: { on: true, bypass: false, sizeSec: 2.8, dampingHz: 3600, mix: 32 },
    },
  },
  {
    id: 'gated-synth',
    name: 'Gated Transient Pulse',
    state: {
      ...DEFAULT_RACK_STATE,
      adsr: { on: true, bypass: false, attackMs: 12, decayMs: 210, sustain: 42, releaseMs: 140, cycleMs: 500, curve: 'exponential' },
      exciter: { on: true, bypass: false, harmonics: 62, freqHz: 3200, gateThresholdDb: -48 },
      filter: { on: true, bypass: false, mode: 'bandpass', cutoffHz: 2400, resonance: 2.4 },
      delay: { on: true, bypass: false, timeMs: 250, feedback: 40, mix: 30 },
      reverb: { on: true, bypass: false, sizeSec: 1.9, dampingHz: 6200, mix: 24 },
    },
  },
  {
    id: 'clean-unity',
    name: 'Clean Unity Reference',
    state: {
      input: { on: true, bypass: false, gainDb: 0, trimDb: 0 },
      comp1: { on: true, bypass: true, thresholdDb: -18, ratio: 4, limiterCeilingDb: -1, attackMs: 12 },
      eq: { on: true, bypass: true, bands: new Array(12).fill(0) },
      amp: { on: true, bypass: true, drive: 0, bias: 0, outputTrimDb: 0 },
      exciter: { on: true, bypass: true, harmonics: 0, freqHz: 3800, gateThresholdDb: -70 },
      output: { on: true, bypass: false, masterDb: 0, pan: 0 },
      adsr: { on: false, bypass: false, attackMs: 20, decayMs: 250, sustain: 80, releaseMs: 250, cycleMs: 1000, curve: 'linear' },
      comp2: { on: false, bypass: false, thresholdDb: -20, ratio: 3, mix: 50, makeupDb: 0 },
      filter: { on: false, bypass: false, mode: 'lowpass', cutoffHz: 18000, resonance: 0.7 },
      delay: { on: false, bypass: false, timeMs: 280, feedback: 30, mix: 0 },
      echo: { on: false, bypass: false, timeMs: 420, repeats: 35, toneHz: 3000, mix: 0 },
      reverb: { on: false, bypass: false, sizeSec: 1.5, dampingHz: 5000, mix: 0 },
    },
  },
];
