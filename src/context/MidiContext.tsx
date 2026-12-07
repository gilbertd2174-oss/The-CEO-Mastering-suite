import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

export interface MidiBinding {
  sourceType: 'cc' | 'note' | 'pitchbend';
  channel: number; // 1..16
  number: number; // CC number 0..127 or Note number 0..127 (0 for pitchbend)
}

export interface MidiControlMeta {
  id: string;
  label: string;
  kind: 'continuous' | 'toggle';
  min?: number;
  max?: number;
  step?: number;
  logarithmic?: boolean;
  onContinuous?: (value: number) => void;
  onToggle?: () => void;
}

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
}

interface MidiContextValue {
  supported: boolean;
  accessState: 'idle' | 'granted' | 'denied' | 'unsupported';
  devices: MidiDeviceInfo[];
  mappings: Record<string, MidiBinding>;
  armedControl: { id: string; label: string } | null;
  lastMessageText: string | null;
  requestAccess: () => Promise<void>;
  armLearn: (id: string, label: string) => void;
  cancelLearn: () => void;
  clearMapping: (id: string) => void;
  clearAllMappings: () => void;
  registerControl: (meta: MidiControlMeta) => () => void;
  formatBinding: (binding: MidiBinding | undefined) => string | null;
  simulateMidiCc: (channel: number, cc: number, value: number) => void;
}

const STORAGE_KEY = 'ceo_midi_mappings_v1';

const MidiContext = createContext<MidiContextValue | null>(null);

function loadStoredMappings(): Record<string, MidiBinding> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, MidiBinding>;
  } catch {
    return {};
  }
}

export function formatMidiBinding(binding: MidiBinding | undefined): string | null {
  if (!binding) return null;
  if (binding.sourceType === 'cc') return `CC${binding.number}`;
  if (binding.sourceType === 'note') return `N${binding.number}`;
  return `PB${binding.channel}`;
}

function bindingEquals(a: MidiBinding, b: MidiBinding): boolean {
  return (
    a.sourceType === b.sourceType &&
    a.channel === b.channel &&
    a.number === b.number
  );
}

function convertNormToValue(norm: number, meta: MidiControlMeta): number {
  const min = meta.min ?? 0;
  const max = meta.max ?? 100;
  const step = meta.step ?? 0.1;
  const clampedNorm = Math.max(0, Math.min(1, norm));

  let raw: number;
  if (meta.logarithmic && min > 0) {
    raw = min * Math.pow(max / min, clampedNorm);
  } else {
    raw = min + clampedNorm * (max - min);
  }
  const stepped = Math.round(raw / step) * step;
  return Number(Math.max(min, Math.min(max, stepped)).toFixed(4));
}

export const MidiProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const supported =
    typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

  const [accessState, setAccessState] = useState<
    'idle' | 'granted' | 'denied' | 'unsupported'
  >(supported ? 'idle' : 'unsupported');
  const [devices, setDevices] = useState<MidiDeviceInfo[]>([]);
  const [mappings, setMappings] = useState<Record<string, MidiBinding>>(
    loadStoredMappings
  );
  const [armedControl, setArmedControl] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [lastMessageText, setLastMessageText] = useState<string | null>(null);

  const controlsRef = useRef<Map<string, MidiControlMeta>>(new Map());
  const mappingsRef = useRef<Record<string, MidiBinding>>(mappings);
  mappingsRef.current = mappings;
  const armedRef = useRef<{ id: string; label: string } | null>(armedControl);
  armedRef.current = armedControl;
  const lastCcValueRef = useRef<Map<string, number>>(new Map());
  const midiAccessRef = useRef<MIDIAccess | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mappings));
    } catch {
      // ignore storage errors
    }
  }, [mappings]);

  // Escape key cancels MIDI Learn
  useEffect(() => {
    if (!armedControl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setArmedControl(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [armedControl]);

  const dispatchBinding = useCallback(
    (binding: MidiBinding, normValue: number, rawByte2: number, isRisingTrigger: boolean) => {
      // If MIDI Learn is armed, bind this incoming message to the armed control
      const armed = armedRef.current;
      if (armed) {
        setMappings((prev) => ({
          ...prev,
          [armed.id]: binding,
        }));
        setArmedControl(null);
        return;
      }

      // Otherwise apply to any mapped controls matching this binding
      const currentMappings = mappingsRef.current;
      for (const [controlId, mapped] of Object.entries(currentMappings)) {
        if (!bindingEquals(mapped, binding)) continue;
        const meta = controlsRef.current.get(controlId);
        if (!meta) continue;

        if (meta.kind === 'continuous' && meta.onContinuous) {
          const val = convertNormToValue(normValue, meta);
          meta.onContinuous(val);
        } else if (meta.kind === 'toggle' && meta.onToggle) {
          if (binding.sourceType === 'note') {
            if (rawByte2 > 0) meta.onToggle();
          } else if (isRisingTrigger) {
            meta.onToggle();
          }
        }
      }
    },
    []
  );

  const handleMidiMessage = useCallback(
    (event: MIDIMessageEvent) => {
      const data = event.data;
      if (!data || data.length < 2) return;

      const status = data[0];
      const msgType = status & 0xf0;
      const channel = (status & 0x0f) + 1;
      const d1 = data[1];
      const d2 = data.length > 2 ? data[2] : 0;

      // Control Change
      if (msgType === 0xb0) {
        const key = `${channel}:cc:${d1}`;
        const prevVal = lastCcValueRef.current.get(key) ?? 0;
        lastCcValueRef.current.set(key, d2);
        const isRising = d2 >= 64 && prevVal < 64;
        setLastMessageText(`CH ${channel} · CC ${d1} = ${d2}`);
        dispatchBinding(
          { sourceType: 'cc', channel, number: d1 },
          d2 / 127,
          d2,
          isRising
        );
        return;
      }

      // Note On
      if (msgType === 0x90 && d2 > 0) {
        setLastMessageText(`CH ${channel} · Note ${d1} (Vel ${d2})`);
        dispatchBinding(
          { sourceType: 'note', channel, number: d1 },
          d2 / 127,
          d2,
          true
        );
        return;
      }

      // Pitch Bend
      if (msgType === 0xe0 && data.length >= 3) {
        const val14 = (d2 << 7) | d1;
        setLastMessageText(`CH ${channel} · PitchBend ${val14}`);
        dispatchBinding(
          { sourceType: 'pitchbend', channel, number: 0 },
          val14 / 16383,
          d2,
          val14 >= 8192
        );
      }
    },
    [dispatchBinding]
  );

  const syncInputs = useCallback(
    (access: MIDIAccess) => {
      const list: MidiDeviceInfo[] = [];
      access.inputs.forEach((input) => {
        input.onmidimessage = handleMidiMessage;
        list.push({
          id: input.id,
          name: input.name || 'MIDI Input',
          manufacturer: input.manufacturer || 'Generic',
          state: input.state,
        });
      });
      setDevices(list);
    },
    [handleMidiMessage]
  );

  const requestAccess = useCallback(async () => {
    if (!supported) {
      setAccessState('unsupported');
      return;
    }
    try {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      midiAccessRef.current = access;
      setAccessState('granted');
      syncInputs(access);
      access.onstatechange = () => syncInputs(access);
    } catch {
      setAccessState('denied');
    }
  }, [supported, syncInputs]);

  // Attempt silent Web MIDI init on mount if supported
  useEffect(() => {
    if (supported) {
      void requestAccess();
    }
  }, [supported, requestAccess]);

  const armLearn = useCallback(
    (id: string, label: string) => {
      if (accessState === 'idle' && supported) {
        void requestAccess();
      }
      setArmedControl((prev) => (prev?.id === id ? null : { id, label }));
    },
    [accessState, supported, requestAccess]
  );

  const cancelLearn = useCallback(() => {
    setArmedControl(null);
  }, []);

  const clearMapping = useCallback((id: string) => {
    setMappings((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setArmedControl((prev) => (prev?.id === id ? null : prev));
  }, []);

  const clearAllMappings = useCallback(() => {
    setMappings({});
    setArmedControl(null);
  }, []);

  const registerControl = useCallback((meta: MidiControlMeta) => {
    controlsRef.current.set(meta.id, meta);
    return () => {
      controlsRef.current.delete(meta.id);
    };
  }, []);

  const simulateMidiCc = useCallback(
    (channel: number, cc: number, value: number) => {
      const clamped = Math.max(0, Math.min(127, Math.round(value)));
      const key = `${channel}:cc:${cc}`;
      const prevVal = lastCcValueRef.current.get(key) ?? 0;
      lastCcValueRef.current.set(key, clamped);
      setLastMessageText(`CH ${channel} · CC ${cc} = ${clamped}`);
      dispatchBinding(
        { sourceType: 'cc', channel, number: cc },
        clamped / 127,
        clamped,
        clamped >= 64 && prevVal < 64
      );
    },
    [dispatchBinding]
  );

  return (
    <MidiContext.Provider
      value={{
        supported,
        accessState,
        devices,
        mappings,
        armedControl,
        lastMessageText,
        requestAccess,
        armLearn,
        cancelLearn,
        clearMapping,
        clearAllMappings,
        registerControl,
        formatBinding: formatMidiBinding,
        simulateMidiCc,
      }}
    >
      {children}
    </MidiContext.Provider>
  );
};

export function useMidi(): MidiContextValue {
  const ctx = useContext(MidiContext);
  if (!ctx) {
    throw new Error('useMidi must be used within a MidiProvider');
  }
  return ctx;
}
