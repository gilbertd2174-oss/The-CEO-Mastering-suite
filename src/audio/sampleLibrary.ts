export interface BuiltInSample {
  id: string;
  name: string;
  description: string;
  durationSec: number;
}

export const BUILT_IN_SAMPLES: BuiltInSample[] = [
  {
    id: 'studio-groove',
    name: 'Studio Drum & Sub Loop',
    description: '112 BPM punchy kick, crisp snare, hats & warm analog sub',
    durationSec: 4.285,
  },
  {
    id: 'analog-chords',
    name: 'Analog Synth & Bass Arp',
    description: 'Rich stereo saw/triangle chords with resonant bassline',
    durationSec: 4.0,
  },
  {
    id: 'funk-rhodes',
    name: 'Electric Keys & Pluck',
    description: 'Dynamic transient electric piano + percussive bass plucks',
    durationSec: 4.0,
  },
  {
    id: 'full-spectrum',
    name: 'Full-Band Harmonic Sweep',
    description: 'Broadband pink-harmonic reference for EQ & filter calibration',
    durationSec: 4.0,
  },
];

function createNoise(length: number): Float32Array {
  const arr = new Float32Array(length);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    arr[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
  }
  return arr;
}

export function synthesizeBuiltInSample(
  ctx: BaseAudioContext,
  sampleId: string
): AudioBuffer {
  const sampleRate = ctx.sampleRate;

  if (sampleId === 'studio-groove') {
    const bpm = 112;
    const beatDur = 60 / bpm;
    const totalDur = beatDur * 8;
    const len = Math.floor(sampleRate * totalDur);
    const buffer = ctx.createBuffer(2, len, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    const noise = createNoise(len);

    // Kick hits on 0, 1.5, 2, 3.5, 4, 5.5, 6, 7.25 beats
    const kickBeats = [0, 1.5, 2, 3.5, 4, 5.5, 6, 7.25];
    for (const beat of kickBeats) {
      const start = Math.floor(beat * beatDur * sampleRate);
      const dur = Math.floor(0.28 * sampleRate);
      let phase = 0;
      for (let i = 0; i < dur && start + i < len; i++) {
        const t = i / sampleRate;
        const freq = 46 + 135 * Math.exp(-t * 36);
        phase += (2 * Math.PI * freq) / sampleRate;
        const env = Math.exp(-t * 11) * Math.min(1, t * 400);
        const s = Math.tanh(Math.sin(phase) * 1.45) * env * 0.62;
        left[start + i] += s;
        right[start + i] += s;
      }
    }

    // Snare hits on 1, 3, 5, 7 beats
    const snareBeats = [1, 3, 5, 7];
    for (const beat of snareBeats) {
      const start = Math.floor(beat * beatDur * sampleRate);
      const dur = Math.floor(0.22 * sampleRate);
      for (let i = 0; i < dur && start + i < len; i++) {
        const t = i / sampleRate;
        const body = Math.sin(2 * Math.PI * 185 * t * Math.exp(-t * 4)) * Math.exp(-t * 22) * 0.35;
        const snap = noise[start + i] * Math.exp(-t * 17) * 0.95;
        left[start + i] += (body + snap) * 0.55;
        right[start + i] += (body + snap * 0.92) * 0.55;
      }
    }

    // 16th-note Hi-hats
    for (let step = 0; step < 32; step++) {
      const start = Math.floor(step * (beatDur / 4) * sampleRate);
      const open = step % 8 === 6;
      const dur = Math.floor((open ? 0.14 : 0.045) * sampleRate);
      const accent = step % 2 === 0 ? 0.36 : 0.19;
      for (let i = 1; i < dur && start + i < len; i++) {
        const t = i / sampleRate;
        const hpNoise = noise[start + i] - noise[start + i - 1];
        const env = Math.exp(-t * (open ? 22 : 75));
        const val = hpNoise * env * accent;
        left[start + i] += val * 0.85;
        right[start + i] += val * 1.05;
      }
    }

    // Warm sub bass groove
    const bassNotes = [55, 55, 65.41, 73.42, 55, 55, 82.41, 73.42];
    for (let idx = 0; idx < bassNotes.length; idx++) {
      const freq = bassNotes[idx];
      const start = Math.floor(idx * beatDur * sampleRate);
      const dur = Math.floor(beatDur * 0.88 * sampleRate);
      for (let i = 0; i < dur && start + i < len; i++) {
        const t = i / sampleRate;
        const env = Math.min(1, t * 80) * Math.exp(-t * 2.8);
        const s =
          (Math.sin(2 * Math.PI * freq * t) * 0.7 +
            Math.sin(4 * Math.PI * freq * t) * 0.25) *
          env *
          0.32;
        left[start + i] += s;
        right[start + i] += s;
      }
    }

    return buffer;
  }

  if (sampleId === 'analog-chords') {
    const totalDur = 4.0;
    const len = Math.floor(sampleRate * totalDur);
    const buffer = ctx.createBuffer(2, len, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    const chords = [
      [130.81, 196.0, 246.94, 293.66], // Cmaj9
      [110.0, 164.81, 220.0, 261.63],  // Am7
      [87.31, 130.81, 174.61, 220.0],  // Fmaj7
      [98.0, 146.83, 196.0, 246.94],   // G6
    ];

    for (let c = 0; c < chords.length; c++) {
      const start = Math.floor(c * 1.0 * sampleRate);
      const dur = Math.floor(0.98 * sampleRate);
      const chord = chords[c];
      for (let i = 0; i < dur && start + i < len; i++) {
        const t = i / sampleRate;
        const env = Math.min(1, t * 28) * Math.exp(-t * 1.5);
        let lSum = 0;
        let rSum = 0;
        for (let n = 0; n < chord.length; n++) {
          const f = chord[n];
          const detuneL = f * 0.997;
          const detuneR = f * 1.003;
          // Rich soft-saw harmonic stack
          const waveL =
            Math.sin(2 * Math.PI * detuneL * t) * 0.55 +
            Math.sin(4 * Math.PI * detuneL * t) * 0.25 +
            Math.sin(6 * Math.PI * detuneL * t) * 0.14 +
            Math.sin(8 * Math.PI * detuneL * t) * 0.08;
          const waveR =
            Math.sin(2 * Math.PI * detuneR * t) * 0.55 +
            Math.sin(4 * Math.PI * detuneR * t) * 0.25 +
            Math.sin(6 * Math.PI * detuneR * t) * 0.14 +
            Math.sin(8 * Math.PI * detuneR * t) * 0.08;
          lSum += waveL;
          rSum += waveR;
        }
        // Rhythmic pulse arp overlay
        const arpIdx = Math.floor(t * 8) % chord.length;
        const arpLocalT = (t * 8) % 1;
        const arpEnv = Math.exp(-arpLocalT * 6.5);
        const arpFreq = chord[arpIdx] * 2;
        const arpSig = Math.sin(2 * Math.PI * arpFreq * t) * arpEnv * 0.28;

        left[start + i] += (lSum * 0.16 * env) + arpSig * 0.85;
        right[start + i] += (rSum * 0.16 * env) + arpSig * 1.05;
      }
    }
    return buffer;
  }

  if (sampleId === 'funk-rhodes') {
    const totalDur = 4.0;
    const len = Math.floor(sampleRate * totalDur);
    const buffer = ctx.createBuffer(2, len, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    const hits = [
      { t: 0.0, notes: [261.63, 329.63, 392.0, 493.88] },
      { t: 0.375, notes: [293.66, 349.23, 440.0, 523.25] },
      { t: 0.75, notes: [261.63, 329.63, 392.0, 493.88] },
      { t: 1.5, notes: [220.0, 261.63, 329.63, 392.0] },
      { t: 2.0, notes: [196.0, 246.94, 293.66, 392.0] },
      { t: 2.375, notes: [220.0, 293.66, 349.23, 440.0] },
      { t: 3.0, notes: [174.61, 220.0, 261.63, 349.23] },
      { t: 3.5, notes: [196.0, 246.94, 329.63, 392.0] },
    ];

    for (const hit of hits) {
      const start = Math.floor(hit.t * sampleRate);
      const dur = Math.floor(0.55 * sampleRate);
      for (let i = 0; i < dur && start + i < len; i++) {
        const t = i / sampleRate;
        const env = Math.min(1, t * 180) * Math.exp(-t * 5.2);
        const tineEnv = Math.exp(-t * 28);
        let sum = 0;
        for (const f of hit.notes) {
          sum +=
            Math.sin(2 * Math.PI * f * t) * 0.65 +
            Math.sin(2 * Math.PI * f * 4 * t) * tineEnv * 0.22;
        }
        const panL = 0.5 + 0.15 * Math.sin(hit.t * 4);
        const panR = 1 - panL;
        left[start + i] += sum * env * 0.18 * panL * 1.6;
        right[start + i] += sum * env * 0.18 * panR * 1.6;
      }
    }
    return buffer;
  }

  // 'full-spectrum' harmonic sweep + broadband pulse
  const totalDur = 4.0;
  const len = Math.floor(sampleRate * totalDur);
  const buffer = ctx.createBuffer(2, len, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const noise = createNoise(len);

  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const progress = t / totalDur;
    const sweepFreq = 45 * Math.pow(220, progress); // 45Hz -> ~10kHz log sweep
    phase += (2 * Math.PI * sweepFreq) / sampleRate;
    const sweep = Math.sin(phase) * 0.28;
    const pulse = (Math.sin(2 * Math.PI * 110 * t) * 0.25 + noise[i] * 0.35) * (0.4 + 0.6 * Math.abs(Math.sin(Math.PI * t * 2)));
    const fade = Math.min(1, t * 30) * Math.min(1, (totalDur - t) * 30);
    left[i] = (sweep + pulse) * fade * 0.65;
    right[i] = (sweep * 0.96 + pulse) * fade * 0.65;
  }
  return buffer;
}
