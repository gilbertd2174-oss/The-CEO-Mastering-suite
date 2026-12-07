import React, { useEffect, useRef } from 'react';

interface MasterWaveOutputProps {
  waveform: Float32Array;
  peakDb: number;
  isPlaying: boolean;
  playbackTime: number;
  duration: number;
}

export const MasterWaveOutput: React.FC<MasterWaveOutputProps> = ({
  waveform,
  peakDb,
  isPlaying,
  playbackTime,
  duration,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle oscilloscope reticle
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();

    // Waveform trace
    if (waveform && waveform.length > 0) {
      ctx.beginPath();
      const slice = w / waveform.length;
      for (let i = 0; i < waveform.length; i++) {
        const x = i * slice;
        const y = h / 2 - waveform[i] * (h * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isPlaying ? '#22d3ee' : '#475569';
      ctx.lineWidth = 1.75;
      ctx.stroke();
    }
  }, [waveform, isPlaying]);

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 10);
    return `${m}:${s.toString().padStart(2, '0')}.${ms}`;
  };

  return (
    <div className="rack-screen flex items-center gap-3 px-3 py-1.5 rounded-md min-w-[280px] flex-1 max-w-[480px]">
      <div className="flex flex-col shrink-0">
        <span className="text-[9px] font-mono-tabular uppercase tracking-wider text-slate-400">
          Sample Wave Output
        </span>
        <span className="font-mono-tabular text-xs font-semibold text-cyan-300">
          {formatTime(playbackTime)} / {formatTime(duration)}
        </span>
        <span className="font-mono-tabular text-[10px] text-amber-400">
          PK {peakDb <= -58 ? '-∞' : `${peakDb > 0 ? '+' : ''}${peakDb.toFixed(1)}`} dBFS
        </span>
      </div>

      <canvas
        ref={canvasRef}
        width={340}
        height={46}
        className="w-full h-[46px] rounded-sm"
      />
    </div>
  );
};
