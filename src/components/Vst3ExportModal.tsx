import React, { useState } from 'react';
import { Check, Copy, Download, Package, X } from 'lucide-react';
import { isJuceVst3Host, triggerBlobDownload } from '../audio/vst3Bridge';
import { generateVst3ProjectFiles } from '../audio/vst3Generator';
import { CeoRackState } from '../types/dsp';
import { buildZipBlob } from '../utils/zipBuilder';

interface Vst3ExportModalProps {
  rack: CeoRackState;
  bpm: number;
}

const WIN_CMD = 'build_windows.bat  (or: cmake -B build_win -G "Visual Studio 17 2022" -A x64 && cmake --build build_win --config Release)';

export const Vst3ExportControl: React.FC<Vst3ExportModalProps> = ({ rack, bpm }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const hostedInDaw = isJuceVst3Host();

  const handleDownloadProjectZip = () => {
    const files = generateVst3ProjectFiles(rack, bpm);
    const zipBlob = buildZipBlob(files);
    triggerBlobDownload(zipBlob, 'TheCEO_VST3_Windows_Plugin.zip');
  };

  const handleDownloadPreset = () => {
    const json = JSON.stringify(
      {
        plugin: 'The CEO — Compression Equalizing Operations',
        format: 'VST3',
        platform: 'Windows x64 / Cross-Platform',
        bpm,
        rack,
      },
      null,
      2
    );
    triggerBlobDownload(
      new Blob([json], { type: 'application/json' }),
      'TheCEO_Preset.vstpreset.json'
    );
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(
        'cmake -B build_win -G "Visual Studio 17 2022" -A x64 && cmake --build build_win --config Release --parallel'
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-amber-300 border border-white/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        title="Export Windows-Compatible JUCE C++ VST3 Plugin Project"
      >
        <Package className="w-3.5 h-3.5 text-amber-400" />
        <span>VST3</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-lg bg-[#0b0c0f] border border-white/80 shadow-2xl p-5 text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/15">
              <div>
                <h2 className="font-display text-lg font-bold tracking-wider uppercase text-slate-50">
                  The CEO <span className="text-amber-400">VST3</span> · Windows &amp; DAW Export
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Windows 10/11 x64 (MSVC + Edge WebView2) · JUCE 8 + CMake VST3 Project
                </p>
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close VST3 Export Modal"
                className="p-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-[#12141a] border border-slate-800 rounded p-3 font-mono-tabular">
                <div>
                  <span className="text-slate-400 block text-[10px]">WINDOWS TARGET</span>
                  <span className="text-amber-300 font-semibold">Win 10/11 x64 · WebView2 Static</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">VST3 INSTALL PATH</span>
                  <span className="text-cyan-300 font-semibold">%LOCALAPPDATA%\Programs\Common\VST3</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">HOST BRIDGE</span>
                  <span className={hostedInDaw ? 'text-emerald-400' : 'text-slate-200'}>
                    {hostedInDaw ? 'JUCE DAW Host Connected' : 'Web Standalone (Ready for JUCE)'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">SNAPSHOT TEMPO</span>
                  <span className="text-slate-200">{bpm} BPM · 12 Modules (CeoA/Ceo1)</span>
                </div>
              </div>

              <p className="text-slate-300 leading-relaxed">
                The exported zip includes a one-click <code className="text-amber-300">build_windows.bat</code> script, Visual Studio 2022 x64 CMake config, static <code className="text-cyan-300">WebView2</code> integration (using a writable <code className="text-slate-200">%TEMP%</code> cache folder so DAWs never hit permission errors), and all 12 modules pre-loaded with your live settings.
              </p>

              {/* Build Command */}
              <div className="bg-[#050608] border border-slate-800 rounded p-2.5 flex items-center justify-between gap-2">
                <code className="font-mono-tabular text-[11px] text-cyan-300 overflow-x-auto whitespace-nowrap">
                  {WIN_CMD}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCommand()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-mono-tabular cursor-pointer shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleDownloadPreset}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Export Preset JSON</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadProjectZip}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 border border-amber-300 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Windows VST3 Project (.zip)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
