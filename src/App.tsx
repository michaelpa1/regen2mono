import { createSignal, Show } from 'solid-js';
import { Upload, Loader2, CheckCircle, AlertCircle, Sparkles, Activity } from 'lucide-solid';
import { processAudioFile, getDiagnostics } from './audioProcessor';

type AppState = 'idle' | 'hover' | 'processing' | 'analyzed' | 'success' | 'error';

function App() {
  const [state, setState] = createSignal<AppState>('idle');
  const [statusMessage, setStatusMessage] = createSignal<string>('Drag & drop an audio file here');
  const [insight, setInsight] = createSignal<string>('');
  const [originalFileName, setOriginalFileName] = createSignal<string>('');
  const [telemetry, setTelemetry] = createSignal<{correlation: number, peak: number, rms: number, crestFactor: number, zcrVariance: number, flatness: number, silenceRatio: number, contentType: string} | null>(null);
  const [repairedPhase, setRepairedPhase] = createSignal(false);
  const [pendingDownload, setPendingDownload] = createSignal<{ blob: Blob; filename: string } | null>(null);
  
  let fileInputRef: HTMLInputElement | undefined;

  const isAdmissible = () => !insight().includes('Unsalvageable');

  const executeFix = () => {
    const fileData = pendingDownload();
    if (!fileData) return;

    setStatusMessage('Encoding WAV...');
    setState('processing');

    setTimeout(() => {
      const url = URL.createObjectURL(fileData.blob);
      const a = document.createElement('a');
      a.style.display = 'none';
      a.href = url;
      a.download = fileData.filename;
      
      document.body.appendChild(a);
      a.click();
      
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 100);

      setState('success');
      setStatusMessage('Success! File downloaded.');
    }, 500); // UI feedback delay
  };

  const generateLocalInsights = (diagnostics: any) => {
    setTelemetry({
      correlation: diagnostics.correlation || 0,
      peak: diagnostics.peak || 0,
      rms: diagnostics.rms || 0,
      crestFactor: diagnostics.crestFactor || 0,
      zcrVariance: diagnostics.zcrVariance || 0,
      flatness: diagnostics.flatness || 0,
      silenceRatio: diagnostics.silenceRatio || 0,
      contentType: diagnostics.contentType || 'Speech'
    });
    setInsight(getDiagnostics(diagnostics));
  };

  const resetState = () => {
    setState('idle');
    setStatusMessage('Drag & drop an audio file here');
    setRepairedPhase(false);
    setInsight('');
    setTelemetry(null);
    setPendingDownload(null);
    setOriginalFileName('');
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (state() === 'idle' || state() === 'hover' || state() === 'analyzed' || state() === 'success' || state() === 'error') {
      setState('hover');
    }
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    if (state() === 'hover') {
      resetState();
    }
  };

  const handleDrop = async (e: DragEvent) => {
    e.preventDefault();
    if (state() === 'processing') return;

    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      await handleFile(file);
    } else {
      resetState();
    }
  };

  const onFileInputChange = async (e: Event) => {
    const target = e.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      await handleFile(target.files[0]);
    }
  };

  const handleFile = async (file: File) => {
    const validTypes = ['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'video/mp4', 'video/quicktime'];
    if (!validTypes.includes(file.type) && !file.name.match(/\.(mp3|wav|m4a|mp4|mov)$/i)) {
      setState('error');
      setStatusMessage('Invalid file type. Please upload MP3, WAV, M4A, MP4, or MOV.');
      setTimeout(resetState, 4000);
      return;
    }

    setState('processing');
    setStatusMessage('Decoding and checking audio telemetry...');
    setRepairedPhase(false);
    setInsight('');
    setOriginalFileName(file.name);

    try {
      const { blob, diagnostics } = await processAudioFile(file);
      
      if (diagnostics.repairedPhase) {
        setRepairedPhase(true);
      }

      generateLocalInsights(diagnostics);

      const originalName = file.name;
      const baseName = originalName.substring(0, originalName.lastIndexOf('.')) || originalName;
      setPendingDownload({ blob, filename: `${baseName}-mono.wav` });

      setState('analyzed');
      setStatusMessage(isAdmissible() ? 'Analysis Complete. Ready to Fix.' : 'Analysis Complete. File Inadmissible.');
      
    } catch (err: any) {
      console.error(err);
      setState('error');
      setStatusMessage(err.message || 'Error processing audio file.');
      setTimeout(resetState, 5000);
    }
  };

  return (
    <div class="min-h-screen flex items-center justify-center p-6 text-center relative overflow-hidden">
      <div class="max-w-md w-full z-10 relative">
        <h1 class="text-4xl font-semibold mb-3 text-white tracking-tight">Voice ReGen Fixer</h1>
        <p class="text-sm text-[var(--color-text-dim)] mb-8">Files failing in ReGen? Drag them here and we'll fix that</p>
        
        <div 
          class={`relative rounded-xl border-2 transition-all duration-300 ease-in-out cursor-pointer group flex flex-col items-center justify-center min-h-[240px] shadow-lg
            ${state() === 'idle' ? 'border-[var(--color-brand-yellow)] bg-[var(--color-brand-yellow)] hover:bg-[#ffce33]' : ''}
            ${state() === 'hover' ? 'border-white bg-[#ffce33] scale-[1.02] shadow-xl shadow-[var(--color-brand-yellow)]/20' : ''}
            ${state() === 'processing' ? 'border-dashed border-[var(--color-brand-yellow)] bg-[var(--color-bg-card)] opacity-80 cursor-wait' : ''}
            ${state() === 'success' ? 'border-green-500/50 bg-green-500/10' : ''}
            ${state() === 'error' ? 'border-red-500/50 bg-red-500/10' : ''}
          `}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => {
            if (state() === 'idle' || state() === 'error' || state() === 'success' || (state() === 'analyzed' && !isAdmissible())) {
              fileInputRef?.click();
            }
          }}
        >
          <input
            type="file"
            accept="audio/mpeg, audio/wav, audio/mp4, audio/x-m4a, video/mp4, video/quicktime, .mp3, .wav, .m4a, .mp4, .mov"
            class="hidden"
            ref={fileInputRef}
            onChange={onFileInputChange}
          />

          {/* IDLE & HOVER STATE */}
          <Show when={state() === 'idle' || state() === 'hover'}>
            <div class="flex flex-col sm:flex-row items-center gap-6 text-center sm:text-left">
              <div class="bg-[#000000] text-white w-20 h-20 rounded-full flex items-center justify-center shadow-lg transition-transform group-hover:scale-105">
                <Upload stroke-width={2.5} class="w-10 h-10" />
              </div>
              <div>
                <h3 class="text-3xl font-bold text-black tracking-tight mb-1">Click to Add</h3>
                <p class="text-black/80 font-medium text-lg">Or drag and drop your files</p>
                <p class="text-black/60 text-sm mt-3 font-semibold">SUPPORTS MP3, WAV, M4A, MP4, MOV</p>
              </div>
            </div>
          </Show>

          {/* PROCESSING, ANALYZED, SUCCESS, ERROR STATES */}
          <Show when={state() !== 'idle' && state() !== 'hover'}>
            <div class="mb-5 relative">
              <Show when={state() === 'processing'}>
                <Loader2 class="w-16 h-16 text-[var(--color-brand-yellow)] animate-spin mx-auto" />
              </Show>
              <Show when={state() === 'analyzed'}>
                <Activity class="w-16 h-16 text-blue-400 drop-shadow-md mx-auto" />
              </Show>
              <Show when={state() === 'success'}>
                <CheckCircle class="w-16 h-16 text-green-400 drop-shadow-md mx-auto" />
              </Show>
              <Show when={state() === 'error'}>
                <AlertCircle class="w-16 h-16 text-red-500 drop-shadow-md mx-auto" />
              </Show>
            </div>

            <h3 class="text-2xl font-medium text-white mb-1">
              {statusMessage()}
            </h3>
            
            <Show when={originalFileName() && state() !== 'error'}>
              <p class="text-[var(--color-text-dim)] font-mono text-xs max-w-[300px] mx-auto truncate">
                File: {originalFileName()}
              </p>
            </Show>

            {/* Diagnostics Success Badge */}
            <Show when={(state() === 'success' || state() === 'analyzed') && repairedPhase()}>
              <div class="mt-4 inline-flex items-center gap-2 bg-green-500/20 border border-green-500/30 text-green-400 px-4 py-1.5 rounded-full text-sm font-semibold shadow-sm animate-pulse">
                <Sparkles size={16}/> Success: Fixed Phase Issues
              </div>
            </Show>
            
            {/* ACTION BUTTONS */}
            <Show when={state() === 'analyzed' || state() === 'success' || state() === 'error'}>
              <div class="mt-6 flex flex-col gap-3">
                <Show when={state() === 'analyzed' && isAdmissible()}>
                  <button 
                    onClick={(e) => { e.stopPropagation(); executeFix(); }}
                    class="px-8 py-3 bg-[var(--color-brand-yellow)] hover:bg-[#ffce33] text-black font-bold uppercase tracking-wide rounded-full transition-transform hover:scale-105 active:scale-95 shadow-lg flex items-center justify-center gap-2 mx-auto"
                  >
                    <Sparkles size={20} />
                    FIX AND DOWNLOAD
                  </button>
                </Show>

                <button 
                  onClick={(e) => { e.stopPropagation(); resetState(); }}
                  class="text-xs font-semibold text-[var(--color-text-dim)] hover:text-white transition-colors uppercase tracking-widest mt-2 hover:underline"
                >
                  Reset / Start Over
                </button>
              </div>
            </Show>
          </Show>
        </div>

        {/* Diagnostic Insight */}
        <Show when={insight() && state() !== 'idle' && state() !== 'hover'}>
          <div class="mt-6 bg-[var(--color-bg-card)] border border-[var(--color-border)] rounded-xl p-5 text-left shadow-lg transform transition-all duration-500 animate-in fade-in slide-in-from-bottom-5">
            <div class="flex gap-4 items-start border-b border-[var(--color-border)] pb-4 mb-4">
              <div class="bg-[var(--color-brand-yellow)]/20 p-2 rounded-full shrink-0">
                <Activity class="text-[var(--color-brand-yellow)]" size={20} />
              </div>
              <div class="flex-1">
                <h4 class="text-white font-semibold text-sm mb-1 uppercase tracking-wider">Diagnostic Insight</h4>
                <div class="text-sm leading-relaxed mt-2 text-[var(--color-text-dim)] whitespace-pre-wrap space-y-3">
                  {insight()}
                </div>
              </div>
            </div>
            
            {/* The Signal Stats */}
            <Show when={telemetry()}>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">Peak</div>
                  <div class="text-white font-mono text-sm">{telemetry()?.peak.toFixed(4)}</div>
                </div>
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">RMS</div>
                  <div class="text-white font-mono text-sm">{telemetry()?.rms.toFixed(4)}</div>
                </div>
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">Crest</div>
                  <div class="text-white font-mono text-xs mt-0.5">{telemetry()?.crestFactor.toFixed(1)}dB</div>
                </div>
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">ZCR-V</div>
                  <div class="text-white font-mono text-xs mt-0.5">{Math.round(telemetry()?.zcrVariance || 0)}</div>
                </div>
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">Correl</div>
                  <div class="text-white font-mono text-sm">{telemetry()?.correlation.toFixed(4)}</div>
                </div>
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">Flatness</div>
                  <div class="text-white font-mono text-xs mt-0.5">{telemetry()?.flatness.toFixed(4)}</div>
                </div>
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">Silence%</div>
                  <div class="text-[var(--color-brand-yellow)] font-mono text-sm font-bold">{(telemetry()?.silenceRatio! * 100).toFixed(0)}%</div>
                </div>
                <div class="bg-black/20 rounded-lg p-3 text-center border border-[var(--color-border)]">
                  <div class="text-[var(--color-text-dim)] text-[0.65rem] uppercase mb-1 font-semibold tracking-wider">Content</div>
                  <div class="text-white font-mono text-xs mt-0.5 uppercase tracking-wide truncate">{telemetry()?.contentType === 'Speech' ? 'SPEECH' : 'MUSIC'}</div>
                </div>
              </div>
            </Show>
          </div>
        </Show>

      </div>
    </div>
  );
}

export default App;
