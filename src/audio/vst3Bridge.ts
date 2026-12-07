import { CeoRackState } from '../types/dsp';

interface JuceBridgeGlobal {
  backend?: {
    emitEvent?: (eventName: string, payload: unknown) => void;
    addEventListener?: (eventName: string, cb: (payload: unknown) => void) => void;
  };
}

export function isJuceVst3Host(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { __JUCE__?: JuceBridgeGlobal };
  return Boolean(w.__JUCE__?.backend?.emitEvent);
}

export function emitVst3StateToHost(rack: CeoRackState, bpm: number): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { __JUCE__?: JuceBridgeGlobal };
  if (w.__JUCE__?.backend?.emitEvent) {
    w.__JUCE__.backend.emitEvent('ceoStateSync', { bpm, rack });
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
