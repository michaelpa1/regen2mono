export interface AudioDiagnostics {
  clipping: boolean;
  silence: boolean;
  phaseInversion: boolean;
  repairedPhase: boolean;
  technicalError?: string;
  correlation: number;
  peak: number;
  rms: number;
  crestFactor: number;
  zcrVariance: number;
  highNoiseFloor: boolean;
  flatness: number;
  silenceRatio: number;
  contentType?: 'Speech' | 'Music/Ambient' | 'Music/Singing';
}

export function getDiagnostics(diagnostics: AudioDiagnostics): string {
  const messages: string[] = [];

  // Phase
  if (diagnostics.repairedPhase) {
    messages.push('REPAIRED: Inverted phase detected (L/R fighting). Salvaged Left channel for a stable mono image.');
  }

  // Content
  if (diagnostics.contentType === 'Music/Singing' || diagnostics.contentType === 'Music/Ambient') {
    messages.push('NOTICE: Melodic/Music detected. ReGen is trained on spoken dialogue and may struggle with singing even if signal levels are perfect.');
  }

  // Quality (Clipping / Noise)
  if (diagnostics.silence) {
    messages.push('Silence/Low Level Error: Audio is too quiet. Unsalvageable.');
  } else if (diagnostics.highNoiseFloor || diagnostics.clipping) {
    messages.push('CAUTION: High noise floor or clipping detected. Intelligibility may be low due to road noise or digital distortion.');
  }

  // Success (Only if no content/quality alerts!)
  if (!diagnostics.silence && !diagnostics.highNoiseFloor && !diagnostics.clipping && diagnostics.contentType === 'Speech') {
    messages.push('VALIDATED: Healthy speech signal detected with clear transients and low background noise.');
  }

  return messages.join('\n\n');
}

export async function processAudioFile(file: File): Promise<{ blob: Blob; diagnostics: AudioDiagnostics }> {
  const arrayBuffer = await file.arrayBuffer();
  
  const ctx = new window.AudioContext({ sampleRate: 44100 });
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer);
  } finally {
    ctx.close();
  }

  const channels = audioBuffer.numberOfChannels;
  const left = audioBuffer.getChannelData(0);
  
  let correlation = 1;
  let finalData: Float32Array;
  let phaseInversion = false;
  let repairedPhase = false;

  if (channels > 1) {
    const right = audioBuffer.getChannelData(1);
    let sumL2 = 0; let sumR2 = 0; let sumLR = 0;
    
    for (let i = 0; i < left.length; i++) {
        const l = left[i]; const r = right[i];
        sumL2 += l*l; sumR2 += r*r; sumLR += l*r;
    }
    if (sumL2 > 0 && sumR2 > 0) {
        correlation = sumLR / Math.sqrt(sumL2 * sumR2);
    }
    
    if (correlation < -0.5) {
        phaseInversion = true;
        repairedPhase = true;
        finalData = left;
    } else {
        finalData = new Float32Array(left.length);
        for (let i = 0; i < left.length; i++) {
            finalData[i] = (left[i] + right[i]) / 2;
        }
    }
  } else {
    finalData = left;
  }

  let peak = 0;
  let sum2 = 0;
  for (let i = 0; i < finalData.length; i++) {
      const val = finalData[i];
      const absVal = Math.abs(val);
      if (absVal > peak) peak = absVal;
      sum2 += val * val;
  }
  const rms = Math.sqrt(sum2 / finalData.length);
  const crestFactor = rms > 0 ? 20 * Math.log10(peak / rms) : 0;

  const frameSize = 2048; // ~46.4ms
  const numFrames = Math.floor(finalData.length / frameSize);
  
  let zcrArray: number[] = [];
  let rmsFrames: number[] = [];
  
  for(let f = 0; f < numFrames; f++) {
      let zcr = 0;
      let frameSum2 = 0;
      const start = f * frameSize;
      
      for(let i = 1; i < frameSize; i++) {
          const idx = start + i;
          const prevIdx = idx - 1;
          if ((finalData[prevIdx] >= 0 && finalData[idx] < 0) || (finalData[prevIdx] < 0 && finalData[idx] >= 0)) {
              zcr++;
          }
          frameSum2 += finalData[idx] * finalData[idx];
      }
      zcrArray.push(zcr);
      rmsFrames.push(Math.sqrt(frameSum2 / frameSize));
  }
  
  const zcrMean = zcrArray.reduce((acc, v) => acc + v, 0) / (numFrames || 1);
  const zcrVariance = zcrArray.reduce((acc, v) => acc + Math.pow(v - zcrMean, 2), 0) / (numFrames || 1);
  
  const noiseWindowFrames = 11;
  let minNoiseRms = Infinity;
  if (numFrames >= noiseWindowFrames) {
      for (let i = 0; i <= numFrames - noiseWindowFrames; i++) {
         let wSum = 0;
         for(let w = 0; w < noiseWindowFrames; w++) {
             wSum += rmsFrames[i + w];
         }
         let wAvg = wSum / noiseWindowFrames;
         if (wAvg < minNoiseRms) minNoiseRms = wAvg;
      }
  } else {
      minNoiseRms = Math.min(...(rmsFrames.length ? rmsFrames : [0]));
  }
  const noiseFloorDb = minNoiseRms > 0 ? 20 * Math.log10(minNoiseRms) : -100;

  const maxRms = Math.max(...(rmsFrames.length ? rmsFrames : [0]));
  const silenceThreshold = maxRms * 0.15;
  let silentBlocks = 0;
  for (let f = 0; f < numFrames; f++) {
      if (rmsFrames[f] < silenceThreshold) {
          silentBlocks++;
      }
  }
  const silenceRatio = numFrames > 0 ? silentBlocks / numFrames : 0;

  const flatness = calculateSpectralFlatness(finalData);

  let contentType: 'Speech' | 'Music/Ambient' | 'Music/Singing' = 'Speech';
  if (silenceRatio < 0.30) {
      contentType = 'Music/Ambient';
  } else if (flatness > 0.05) {
      contentType = 'Music/Ambient';
  } else if (crestFactor < 12 && zcrVariance < 500) {
      contentType = 'Music/Singing';
  } else {
      contentType = 'Speech';
  }

  const diagnostics: AudioDiagnostics = {
      clipping: peak >= 0.99,
      silence: peak < 0.01,
      phaseInversion,
      repairedPhase,
      highNoiseFloor: noiseFloorDb > -40,
      correlation,
      peak,
      rms,
      crestFactor,
      zcrVariance,
      flatness,
      silenceRatio,
      contentType
  };

  // Encode to 16-bit PCM WAV
  const wavBuffer = encodeWAV(finalData, 44100);
  return {
    blob: new Blob([wavBuffer], { type: 'audio/wav' }),
    diagnostics
  };
}

function encodeWAV(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, 'WAVE');

  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);

  writeString(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    let s = Math.max(-1, Math.min(1, samples[i]));
    const val = s < 0 ? s * 0x8000 : s * 0x7FFF;
    view.setInt16(offset, val, true);
  }

  return buffer;
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

function fft(real: Float32Array, imag: Float32Array) {
  let n = real.length;
  // bit reversal
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      let tempReal = real[i];
      let tempImag = imag[i];
      real[i] = real[j];
      imag[i] = imag[j];
      real[j] = tempReal;
      imag[j] = tempImag;
    }
  }

  // Danielson-Lanczos
  for (let len = 2; len <= n; len <<= 1) {
    let angle = -2 * Math.PI / len;
    let wlenReal = Math.cos(angle);
    let wlenImag = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wReal = 1;
      let wImag = 0;
      for (let j = 0; j < len / 2; j++) {
        let uReal = real[i + j];
        let uImag = imag[i + j];
        let vReal = real[i + j + len / 2] * wReal - imag[i + j + len / 2] * wImag;
        let vImag = real[i + j + len / 2] * wImag + imag[i + j + len / 2] * wReal;
        
        real[i + j] = uReal + vReal;
        imag[i + j] = uImag + vImag;
        real[i + j + len / 2] = uReal - vReal;
        imag[i + j + len / 2] = uImag - vImag;
        
        let nextWReal = wReal * wlenReal - wImag * wlenImag;
        let nextWImag = wReal * wlenImag + wImag * wlenReal;
        wReal = nextWReal;
        wImag = nextWImag;
      }
    }
  }
}

function calculateSpectralFlatness(samples: Float32Array): number {
  const n = 4096;
  if (samples.length < n) return 0.5; // fallback
  const start = Math.floor(samples.length / 2) - n/2;
  const chunk = samples.slice(start, start + n);
  
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  
  for (let i=0; i<n; i++) {
    const multiplier = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1))); // Hann window
    real[i] = chunk[i] * multiplier;
  }
  
  fft(real, imag);
  
  let sumLog = 0;
  let sumPower = 0;
  let count = n / 2; // only look at positive frequencies
  const epsilon = 1e-10;
  
  for (let i=0; i<count; i++) {
    const power = real[i] * real[i] + imag[i] * imag[i] + epsilon; 
    sumLog += Math.log(power);
    sumPower += power;
  }
  
  const geometricMean = Math.exp(sumLog / count);
  const arithmeticMean = sumPower / count;
  
  return arithmeticMean > 0 ? geometricMean / arithmeticMean : 0;
}
