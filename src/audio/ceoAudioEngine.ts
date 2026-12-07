import {
  CeoRackState,
  CeoTelemetry,
  EQ_FREQUENCIES,
  SectionId,
  SectionMeterData,
} from '../types/dsp';
import { synthesizeBuiltInSample } from './sampleLibrary';

function dbToGain(db: number): number {
  if (db <= -60) return 0;
  return Math.pow(10, db / 20);
}

function makeTubeCurve(drivePct: number, biasPct: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const drive = 1 + (drivePct / 100) * 14;
  const bias = (biasPct / 100) * 0.35;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    const biased = x + bias;
    curve[i] = Math.tanh(biased * drive) - Math.tanh(bias * drive) * 0.5;
  }
  return curve;
}

function makeExciterCurve(amountPct: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const drive = 1 + (amountPct / 100) * 18;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive) + 0.15 * Math.sin(x * Math.PI * 2);
  }
  return curve;
}

function generateImpulseResponse(
  ctx: AudioContext,
  durationSec: number,
  decayCurve = 2.6
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.max(1024, Math.floor(sr * durationSec));
  const ir = ctx.createBuffer(2, length, sr);
  const left = ir.getChannelData(0);
  const right = ir.getChannelData(1);

  for (let i = 0; i < length; i++) {
    const t = i / length;
    const env = Math.pow(1 - t, decayCurve);
    // Early reflections bump
    const early = i < sr * 0.04 && i % 313 === 0 ? 0.65 : 1.0;
    left[i] = (Math.random() * 2 - 1) * env * early;
    right[i] = (Math.random() * 2 - 1) * env * early;
  }
  return ir;
}

export class CeoAudioEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private currentBuffer: AudioBuffer | null = null;
  private isPlaying = false;
  private isLooping = true;
  private startTime = 0;
  private pauseOffset = 0;
  private playbackRate = 1.0;

  // DSP Nodes
  private inputGain!: GainNode;
  private adsrGain!: GainNode;

  private comp1Node!: DynamicsCompressorNode;
  private limiterNode!: DynamicsCompressorNode;
  private comp1Dry!: GainNode;
  private comp1Wet!: GainNode;

  private comp2Node!: DynamicsCompressorNode;
  private comp2Dry!: GainNode;
  private comp2Wet!: GainNode;
  private comp2Makeup!: GainNode;

  private eqFilters: BiquadFilterNode[] = [];
  private filterNode!: BiquadFilterNode;

  private ampPreGain!: GainNode;
  private ampShaper!: WaveShaperNode;
  private ampOutGain!: GainNode;
  private ampDry!: GainNode;
  private ampWet!: GainNode;

  private gateGain!: GainNode;
  private exciterSplitDry!: GainNode;
  private exciterHPF!: BiquadFilterNode;
  private exciterShaper!: WaveShaperNode;
  private exciterWetGain!: GainNode;

  private delayDry!: GainNode;
  private delayNode!: DelayNode;
  private delayFeedback!: GainNode;
  private delayWet!: GainNode;

  private echoDry!: GainNode;
  private echoNode!: DelayNode;
  private echoToneFilter!: BiquadFilterNode;
  private echoFeedback!: GainNode;
  private echoWet!: GainNode;

  private reverbDry!: GainNode;
  private reverbDamp!: BiquadFilterNode;
  private reverbConvolver!: ConvolverNode;
  private reverbWet!: GainNode;

  private outputGain!: GainNode;
  private outputPan!: StereoPannerNode;
  private safetyLimiter!: DynamicsCompressorNode;

  // Section Analysers
  private analysers!: Record<SectionId, AnalyserNode>;
  private eqAnalyser!: AnalyserNode;

  // Buffers for telemetry
  private timeBuf = new Float32Array(512);
  private eqWaveBuf = new Float32Array(512);
  private waveBuf = new Float32Array(512);
  private freqBuf = new Uint8Array(256);
  private peakHold: Record<SectionId, number> = {
    input: -60,
    comp1: -60,
    eq: -60,
    amp: -60,
    exciter: -60,
    output: -60,
    adsr: -60,
    comp2: -60,
    filter: -60,
    delay: -60,
    echo: -60,
    reverb: -60,
  };
  private ampVuSmoothed = -20;
  private lastAdsrTriggerMs = 0;
  private lastReverbSize = -1;
  private lastState: CeoRackState | null = null;
  private gateOpenState = true;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AudioCtx();
      this.buildGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createAnalyser(ctx: AudioContext, fftSize = 512): AnalyserNode {
    const a = ctx.createAnalyser();
    a.fftSize = fftSize;
    a.smoothingTimeConstant = 0.72;
    return a;
  }

  private buildGraph(ctx: AudioContext): void {
    // Analysers for every single module
    this.analysers = {
      input: this.createAnalyser(ctx),
      adsr: this.createAnalyser(ctx),
      comp1: this.createAnalyser(ctx),
      comp2: this.createAnalyser(ctx),
      eq: this.createAnalyser(ctx, 1024),
      filter: this.createAnalyser(ctx),
      amp: this.createAnalyser(ctx),
      exciter: this.createAnalyser(ctx),
      delay: this.createAnalyser(ctx),
      echo: this.createAnalyser(ctx),
      reverb: this.createAnalyser(ctx),
      output: this.createAnalyser(ctx, 1024),
    };
    this.eqAnalyser = this.analysers.eq;
    this.freqBuf = new Uint8Array(this.eqAnalyser.frequencyBinCount);
    this.eqWaveBuf = new Float32Array(this.eqAnalyser.fftSize);
    this.waveBuf = new Float32Array(this.analysers.output.fftSize);

    // 1. Input
    this.inputGain = ctx.createGain();
    this.inputGain.connect(this.analysers.input);

    // 2. ADSR
    this.adsrGain = ctx.createGain();
    this.analysers.input.connect(this.adsrGain);
    this.adsrGain.connect(this.analysers.adsr);

    // 3. Comp 1 + Limiter
    const comp1In = ctx.createGain();
    this.comp1Dry = ctx.createGain();
    this.comp1Wet = ctx.createGain();
    this.comp1Node = ctx.createDynamicsCompressor();
    this.limiterNode = ctx.createDynamicsCompressor();
    this.limiterNode.ratio.value = 20;
    this.limiterNode.attack.value = 0.001;
    this.limiterNode.release.value = 0.05;

    this.analysers.adsr.connect(comp1In);
    comp1In.connect(this.comp1Dry);
    comp1In.connect(this.comp1Node);
    this.comp1Node.connect(this.limiterNode);
    this.limiterNode.connect(this.comp1Wet);

    const comp1Out = ctx.createGain();
    this.comp1Dry.connect(comp1Out);
    this.comp1Wet.connect(comp1Out);
    comp1Out.connect(this.analysers.comp1);

    // 4. Comp 2 (Second Compressor)
    this.comp2Dry = ctx.createGain();
    this.comp2Wet = ctx.createGain();
    this.comp2Node = ctx.createDynamicsCompressor();
    this.comp2Makeup = ctx.createGain();

    this.analysers.comp1.connect(this.comp2Dry);
    this.analysers.comp1.connect(this.comp2Node);
    this.comp2Node.connect(this.comp2Makeup);
    this.comp2Makeup.connect(this.comp2Wet);

    const comp2Out = ctx.createGain();
    this.comp2Dry.connect(comp2Out);
    this.comp2Wet.connect(comp2Out);
    comp2Out.connect(this.analysers.comp2);

    // 5. 12-Channel Equalizer
    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.45;
      f.gain.value = 0;
      return f;
    });

    let eqChain: AudioNode = this.analysers.comp2;
    for (const f of this.eqFilters) {
      eqChain.connect(f);
      eqChain = f;
    }
    eqChain.connect(this.analysers.eq);

    // 6. Resonant Filter
    this.filterNode = ctx.createBiquadFilter();
    this.filterNode.type = 'allpass';
    this.analysers.eq.connect(this.filterNode);
    this.filterNode.connect(this.analysers.filter);

    // 7. Amplifier Stage
    this.ampDry = ctx.createGain();
    this.ampWet = ctx.createGain();
    this.ampPreGain = ctx.createGain();
    this.ampShaper = ctx.createWaveShaper();
    this.ampShaper.oversample = '2x';
    this.ampOutGain = ctx.createGain();

    this.analysers.filter.connect(this.ampDry);
    this.analysers.filter.connect(this.ampPreGain);
    this.ampPreGain.connect(this.ampShaper);
    this.ampShaper.connect(this.ampOutGain);
    this.ampOutGain.connect(this.ampWet);

    const ampOut = ctx.createGain();
    this.ampDry.connect(ampOut);
    this.ampWet.connect(ampOut);
    ampOut.connect(this.analysers.amp);

    // 8. Exciter + Noise Gate
    this.gateGain = ctx.createGain();
    this.exciterSplitDry = ctx.createGain();
    this.exciterHPF = ctx.createBiquadFilter();
    this.exciterHPF.type = 'highpass';
    this.exciterShaper = ctx.createWaveShaper();
    this.exciterShaper.oversample = '2x';
    this.exciterWetGain = ctx.createGain();

    this.analysers.amp.connect(this.gateGain);
    this.gateGain.connect(this.exciterSplitDry);
    this.gateGain.connect(this.exciterHPF);
    this.exciterHPF.connect(this.exciterShaper);
    this.exciterShaper.connect(this.exciterWetGain);

    const exciterOut = ctx.createGain();
    this.exciterSplitDry.connect(exciterOut);
    this.exciterWetGain.connect(exciterOut);
    exciterOut.connect(this.analysers.exciter);

    // 9. Delay
    this.delayDry = ctx.createGain();
    this.delayNode = ctx.createDelay(2.0);
    this.delayFeedback = ctx.createGain();
    this.delayWet = ctx.createGain();

    this.analysers.exciter.connect(this.delayDry);
    this.analysers.exciter.connect(this.delayNode);
    this.delayNode.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    this.delayNode.connect(this.delayWet);

    const delayOut = ctx.createGain();
    this.delayDry.connect(delayOut);
    this.delayWet.connect(delayOut);
    delayOut.connect(this.analysers.delay);

    // 10. Echo (Warm Tape Echo)
    this.echoDry = ctx.createGain();
    this.echoNode = ctx.createDelay(2.5);
    this.echoToneFilter = ctx.createBiquadFilter();
    this.echoToneFilter.type = 'lowpass';
    this.echoFeedback = ctx.createGain();
    this.echoWet = ctx.createGain();

    this.analysers.delay.connect(this.echoDry);
    this.analysers.delay.connect(this.echoNode);
    this.echoNode.connect(this.echoToneFilter);
    this.echoToneFilter.connect(this.echoFeedback);
    this.echoFeedback.connect(this.echoNode);
    this.echoToneFilter.connect(this.echoWet);

    const echoOut = ctx.createGain();
    this.echoDry.connect(echoOut);
    this.echoWet.connect(echoOut);
    echoOut.connect(this.analysers.echo);

    // 11. Convolution Reverb
    this.reverbDry = ctx.createGain();
    this.reverbDamp = ctx.createBiquadFilter();
    this.reverbDamp.type = 'lowpass';
    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = generateImpulseResponse(ctx, 1.6);
    this.lastReverbSize = 1.6;
    this.reverbWet = ctx.createGain();

    this.analysers.echo.connect(this.reverbDry);
    this.analysers.echo.connect(this.reverbDamp);
    this.reverbDamp.connect(this.reverbConvolver);
    this.reverbConvolver.connect(this.reverbWet);

    const reverbOut = ctx.createGain();
    this.reverbDry.connect(reverbOut);
    this.reverbWet.connect(reverbOut);
    reverbOut.connect(this.analysers.reverb);

    // 12. Master Output
    this.outputGain = ctx.createGain();
    this.outputPan = ctx.createStereoPanner();
    this.safetyLimiter = ctx.createDynamicsCompressor();
    this.safetyLimiter.threshold.value = -0.5;
    this.safetyLimiter.ratio.value = 20;
    this.safetyLimiter.attack.value = 0.001;

    this.analysers.reverb.connect(this.outputGain);
    this.outputGain.connect(this.outputPan);
    this.outputPan.connect(this.safetyLimiter);
    this.safetyLimiter.connect(this.analysers.output);
    this.analysers.output.connect(ctx.destination);
  }

  public loadBuiltInSample(sampleId: string): AudioBuffer {
    const ctx = this.ensureContext();
    const buf = synthesizeBuiltInSample(ctx, sampleId);
    this.setBuffer(buf);
    return buf;
  }

  public async loadAudioFile(file: File): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    this.setBuffer(decoded);
    return decoded;
  }

  private setBuffer(buffer: AudioBuffer): void {
    const wasPlaying = this.isPlaying;
    this.stopSource();
    this.currentBuffer = buffer;
    this.pauseOffset = 0;
    if (wasPlaying) {
      this.play();
    }
  }

  public getBuffer(): AudioBuffer | null {
    return this.currentBuffer;
  }

  public play(): void {
    const ctx = this.ensureContext();
    if (!this.currentBuffer) {
      this.currentBuffer = synthesizeBuiltInSample(ctx, 'studio-groove');
    }
    if (this.isPlaying) return;

    const src = ctx.createBufferSource();
    src.buffer = this.currentBuffer;
    src.loop = this.isLooping;
    src.playbackRate.value = this.playbackRate;
    src.connect(this.inputGain);

    const offset = this.pauseOffset % this.currentBuffer.duration;
    src.start(0, offset);
    this.startTime = ctx.currentTime;
    this.pauseOffset = offset;
    this.sourceNode = src;
    this.isPlaying = true;

    src.onended = () => {
      if (this.sourceNode === src && !this.isLooping) {
        this.isPlaying = false;
        this.pauseOffset = 0;
      }
    };

    if (this.lastState?.adsr.on && !this.lastState.adsr.bypass) {
      this.triggerAdsr(this.lastState);
    }
  }

  public pause(): void {
    if (!this.isPlaying || !this.ctx || !this.currentBuffer) return;
    this.pauseOffset =
      (this.pauseOffset + (this.ctx.currentTime - this.startTime) * this.playbackRate) %
      this.currentBuffer.duration;
    this.stopSource();
    this.isPlaying = false;
  }

  public setLoop(loop: boolean): void {
    this.isLooping = loop;
    if (this.sourceNode) {
      this.sourceNode.loop = loop;
    }
  }

  public setPlaybackRate(rate: number): void {
    const nextRate = Math.max(0.4, Math.min(2.2, rate));
    if (this.isPlaying && this.ctx && this.currentBuffer) {
      this.pauseOffset =
        (this.pauseOffset + (this.ctx.currentTime - this.startTime) * this.playbackRate) %
        this.currentBuffer.duration;
      this.startTime = this.ctx.currentTime;
      if (this.sourceNode) {
        this.sourceNode.playbackRate.setTargetAtTime(nextRate, this.ctx.currentTime, 0.02);
      }
    }
    this.playbackRate = nextRate;
  }

  private stopSource(): void {
    if (this.sourceNode) {
      try {
        this.sourceNode.onended = null;
        this.sourceNode.stop();
        this.sourceNode.disconnect();
      } catch {
        // already stopped
      }
      this.sourceNode = null;
    }
  }

  public triggerAdsr(state: CeoRackState): void {
    if (!this.ctx) return;
    if (!state.adsr.on || state.adsr.bypass) {
      this.adsrGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.015);
      return;
    }
    const now = this.ctx.currentTime;
    const attack = Math.max(0.005, state.adsr.attackMs / 1000);
    const decay = Math.max(0.01, state.adsr.decayMs / 1000);
    const sustain = Math.max(0.02, Math.min(1, state.adsr.sustain / 100));
    const release = Math.max(0.02, state.adsr.releaseMs / 1000);
    const holdDur = Math.max(0.05, state.adsr.cycleMs / 1000 - release * 0.6);
    const curve = state.adsr.curve;

    const g = this.adsrGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0.02, now);

    if (curve === 'linear') {
      g.linearRampToValueAtTime(1.0, now + attack);
      g.linearRampToValueAtTime(sustain, now + attack + decay);
      if (holdDur > attack + decay) {
        g.setValueAtTime(sustain, now + holdDur);
      }
      g.linearRampToValueAtTime(0.02, now + Math.max(attack + decay, holdDur) + release * 0.55);
    } else if (curve === 'logarithmic') {
      g.setTargetAtTime(1.0, now, Math.max(0.003, attack * 0.35));
      g.setTargetAtTime(sustain, now + attack, Math.max(0.005, decay * 0.4));
      const relStart = Math.max(attack + decay, holdDur);
      g.setTargetAtTime(0.02, now + relStart, Math.max(0.008, release * 0.3));
    } else {
      g.exponentialRampToValueAtTime(1.0, now + attack);
      g.exponentialRampToValueAtTime(Math.max(0.03, sustain), now + attack + decay);
      if (holdDur > attack + decay) {
        g.setValueAtTime(Math.max(0.03, sustain), now + holdDur);
      }
      g.exponentialRampToValueAtTime(0.03, now + Math.max(attack + decay, holdDur) + release * 0.55);
    }
    this.lastAdsrTriggerMs = performance.now();
  }

  public applyState(state: CeoRackState): void {
    this.lastState = state;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const tc = 0.018;

    // 1. Input
    if (!state.input.on) {
      this.inputGain.gain.setTargetAtTime(0, now, tc);
    } else if (state.input.bypass) {
      this.inputGain.gain.setTargetAtTime(1, now, tc);
    } else {
      const gain = dbToGain(state.input.gainDb + state.input.trimDb);
      this.inputGain.gain.setTargetAtTime(gain, now, tc);
    }

    // 2. ADSR
    if (!state.adsr.on || state.adsr.bypass) {
      this.adsrGain.gain.cancelScheduledValues(now);
      this.adsrGain.gain.setTargetAtTime(1, now, tc);
    }

    // 3. Comp 1 + Limiter
    const comp1Active = state.comp1.on && !state.comp1.bypass;
    this.comp1Dry.gain.setTargetAtTime(comp1Active ? 0 : 1, now, tc);
    this.comp1Wet.gain.setTargetAtTime(comp1Active ? 1 : 0, now, tc);
    this.comp1Node.threshold.setTargetAtTime(state.comp1.thresholdDb, now, tc);
    this.comp1Node.ratio.setTargetAtTime(state.comp1.ratio, now, tc);
    this.comp1Node.attack.setTargetAtTime(state.comp1.attackMs / 1000, now, tc);
    this.comp1Node.release.setTargetAtTime(0.14, now, tc);
    this.limiterNode.threshold.setTargetAtTime(state.comp1.limiterCeilingDb, now, tc);

    // 4. Comp 2 (Parallel Bus)
    const comp2Active = state.comp2.on && !state.comp2.bypass;
    const comp2Mix = comp2Active ? state.comp2.mix / 100 : 0;
    this.comp2Dry.gain.setTargetAtTime(1 - comp2Mix * 0.65, now, tc);
    this.comp2Wet.gain.setTargetAtTime(comp2Mix, now, tc);
    this.comp2Node.threshold.setTargetAtTime(state.comp2.thresholdDb, now, tc);
    this.comp2Node.ratio.setTargetAtTime(state.comp2.ratio, now, tc);
    this.comp2Node.attack.setTargetAtTime(0.01, now, tc);
    this.comp2Node.release.setTargetAtTime(0.18, now, tc);
    this.comp2Makeup.gain.setTargetAtTime(dbToGain(state.comp2.makeupDb), now, tc);

    // 5. 12-Channel Equalizer
    const eqActive = state.eq.on && !state.eq.bypass;
    for (let i = 0; i < this.eqFilters.length; i++) {
      const gainDb = eqActive ? (state.eq.bands[i] ?? 0) : 0;
      this.eqFilters[i].gain.setTargetAtTime(gainDb, now, tc);
    }

    // 6. Resonant Filter
    const filterActive = state.filter.on && !state.filter.bypass;
    this.filterNode.type = filterActive ? state.filter.mode : 'allpass';
    this.filterNode.frequency.setTargetAtTime(state.filter.cutoffHz, now, tc);
    this.filterNode.Q.setTargetAtTime(state.filter.resonance, now, tc);

    // 7. Amplifier
    const ampActive = state.amp.on && !state.amp.bypass;
    this.ampDry.gain.setTargetAtTime(ampActive ? 0 : 1, now, tc);
    this.ampWet.gain.setTargetAtTime(ampActive ? 1 : 0, now, tc);
    this.ampPreGain.gain.setTargetAtTime(1 + (state.amp.drive / 100) * 1.6, now, tc);
    this.ampShaper.curve = makeTubeCurve(state.amp.drive, state.amp.bias);
    this.ampOutGain.gain.setTargetAtTime(
      dbToGain(state.amp.outputTrimDb) * (1 / (1 + (state.amp.drive / 100) * 0.45)),
      now,
      tc
    );

    // 8. Exciter + Noise Gate
    const exciterActive = state.exciter.on && !state.exciter.bypass;
    this.exciterHPF.frequency.setTargetAtTime(state.exciter.freqHz, now, tc);
    this.exciterShaper.curve = makeExciterCurve(state.exciter.harmonics);
    this.exciterWetGain.gain.setTargetAtTime(
      exciterActive ? (state.exciter.harmonics / 100) * 0.55 : 0,
      now,
      tc
    );
    if (!exciterActive) {
      this.gateGain.gain.setTargetAtTime(1, now, tc);
      this.gateOpenState = true;
    }

    // 9. Delay
    const delayActive = state.delay.on && !state.delay.bypass;
    const delayMix = delayActive ? state.delay.mix / 100 : 0;
    this.delayDry.gain.setTargetAtTime(1, now, tc);
    this.delayNode.delayTime.setTargetAtTime(state.delay.timeMs / 1000, now, tc);
    this.delayFeedback.gain.setTargetAtTime(
      delayActive ? state.delay.feedback / 100 : 0,
      now,
      tc
    );
    this.delayWet.gain.setTargetAtTime(delayMix * 0.85, now, tc);

    // 10. Echo
    const echoActive = state.echo.on && !state.echo.bypass;
    const echoMix = echoActive ? state.echo.mix / 100 : 0;
    this.echoDry.gain.setTargetAtTime(1, now, tc);
    this.echoNode.delayTime.setTargetAtTime(state.echo.timeMs / 1000, now, tc);
    this.echoToneFilter.frequency.setTargetAtTime(state.echo.toneHz, now, tc);
    this.echoFeedback.gain.setTargetAtTime(
      echoActive ? state.echo.repeats / 100 : 0,
      now,
      tc
    );
    this.echoWet.gain.setTargetAtTime(echoMix * 0.9, now, tc);

    // 11. Reverb
    const reverbActive = state.reverb.on && !state.reverb.bypass;
    const revMix = reverbActive ? state.reverb.mix / 100 : 0;
    this.reverbDry.gain.setTargetAtTime(1 - revMix * 0.35, now, tc);
    this.reverbWet.gain.setTargetAtTime(revMix * 1.15, now, tc);
    this.reverbDamp.frequency.setTargetAtTime(state.reverb.dampingHz, now, tc);
    if (Math.abs(state.reverb.sizeSec - this.lastReverbSize) > 0.22) {
      this.reverbConvolver.buffer = generateImpulseResponse(
        this.ctx,
        state.reverb.sizeSec
      );
      this.lastReverbSize = state.reverb.sizeSec;
    }

    // 12. Output
    if (!state.output.on) {
      this.outputGain.gain.setTargetAtTime(0, now, tc);
    } else if (state.output.bypass) {
      this.outputGain.gain.setTargetAtTime(1, now, tc);
      this.outputPan.pan.setTargetAtTime(0, now, tc);
    } else {
      this.outputGain.gain.setTargetAtTime(dbToGain(state.output.masterDb), now, tc);
      this.outputPan.pan.setTargetAtTime(state.output.pan / 100, now, tc);
    }
  }

  private measureAnalyserDb(analyser: AnalyserNode): number {
    analyser.getFloatTimeDomainData(this.timeBuf);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < this.timeBuf.length; i++) {
      const v = this.timeBuf[i];
      sumSq += v * v;
      const abs = Math.abs(v);
      if (abs > peak) peak = abs;
    }
    const rms = Math.sqrt(sumSq / this.timeBuf.length);
    const val = rms * 0.7 + peak * 0.3;
    if (val < 0.0005) return -60;
    return Math.max(-60, Math.min(6, 20 * Math.log10(val)));
  }

  public sampleTelemetry(state: CeoRackState): CeoTelemetry {
    if (!this.ctx || !this.analysers) {
      const emptyMeters = {} as Record<SectionId, SectionMeterData>;
      (Object.keys(this.peakHold) as SectionId[]).forEach((k) => {
        emptyMeters[k] = { levelDb: -60, peakDb: -60, reductionDb: 0, gateOpen: true };
      });
      return {
        meters: emptyMeters,
        ampVuDb: -20,
        eqSpectrum: this.freqBuf,
        eqWaveform: this.eqWaveBuf,
        outputWaveform: this.waveBuf,
        outputPeakDb: -60,
        playbackTime: 0,
        duration: this.currentBuffer?.duration ?? 4,
      };
    }

    // Periodic ADSR trigger when active & playing
    if (
      this.isPlaying &&
      state.adsr.on &&
      !state.adsr.bypass &&
      performance.now() - this.lastAdsrTriggerMs >= state.adsr.cycleMs
    ) {
      this.triggerAdsr(state);
    }

    // Measure every section
    const meters = {} as Record<SectionId, SectionMeterData>;
    const ids = Object.keys(this.analysers) as SectionId[];

    for (const id of ids) {
      const db = this.measureAnalyserDb(this.analysers[id]);
      if (db > this.peakHold[id]) {
        this.peakHold[id] = db;
      } else {
        this.peakHold[id] = Math.max(-60, this.peakHold[id] - 0.6);
      }

      const item: SectionMeterData = {
        levelDb: db,
        peakDb: this.peakHold[id],
      };

      if (id === 'comp1') {
        item.reductionDb =
          state.comp1.on && !state.comp1.bypass
            ? Math.abs(this.comp1Node.reduction) + Math.abs(this.limiterNode.reduction)
            : 0;
      }
      if (id === 'comp2') {
        item.reductionDb =
          state.comp2.on && !state.comp2.bypass
            ? Math.abs(this.comp2Node.reduction)
            : 0;
      }
      if (id === 'exciter') {
        // Real-time Noise Gate envelope follower
        if (state.exciter.on && !state.exciter.bypass && this.isPlaying) {
          const preGateDb = this.measureAnalyserDb(this.analysers.amp);
          const open = preGateDb >= state.exciter.gateThresholdDb;
          this.gateOpenState = open;
          this.gateGain.gain.setTargetAtTime(
            open ? 1 : 0.015,
            this.ctx.currentTime,
            open ? 0.008 : 0.065
          );
        } else {
          this.gateOpenState = true;
        }
        item.gateOpen = this.gateOpenState;
      }

      meters[id] = item;
    }

    // Amp VU Needle Ballistics (-20 dB to +3 dB)
    const ampDb = meters.amp.levelDb;
    const vuTarget = Math.max(-20, Math.min(3, ampDb + 12));
    this.ampVuSmoothed += (vuTarget - this.ampVuSmoothed) * 0.22;

    // EQ Spectrum, EQ Waveform & Output Waveform
    this.eqAnalyser.getByteFrequencyData(this.freqBuf);
    this.eqAnalyser.getFloatTimeDomainData(this.eqWaveBuf);
    this.analysers.output.getFloatTimeDomainData(this.waveBuf);

    const playbackTime =
      this.isPlaying && this.currentBuffer
        ? (this.pauseOffset + (this.ctx.currentTime - this.startTime) * this.playbackRate) %
          this.currentBuffer.duration
        : this.pauseOffset;

    return {
      meters,
      ampVuDb: this.ampVuSmoothed,
      eqSpectrum: this.freqBuf,
      eqWaveform: this.eqWaveBuf,
      outputWaveform: this.waveBuf,
      outputPeakDb: meters.output.peakDb,
      playbackTime,
      duration: this.currentBuffer?.duration ?? 4,
    };
  }
}

export const ceoAudio = new CeoAudioEngine();
