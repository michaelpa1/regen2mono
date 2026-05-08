# Voice ReGen Pre-Flighter: Architecture & Functionality Overview

The Audio Pre-Flighter is a local-first, zero-retention web application built with SolidJS and Tailwind CSS. It processes audio files purely in the browser, offering intelligent mono downmixing, automatic phase-cancellation repair, and a highly advanced native diagnostic engine that categorizes audio as speech or music without any external AI APIs.

## Project Structure

```text
regen2mono/
├── index.html             # Entry point, loads Google Font 'Inter'
├── package.json           # Defines dependencies (SolidJS, Tailwind, Vite, Lucide-Solid)
├── vite.config.ts         # Vite config with SolidJS custom plugins
├── src/
│   ├── index.css          # Tailwind CSS layer imports and global dark-mode Color Variables
│   ├── index.tsx          # SolidJS rendering root
│   ├── App.tsx            # Main UI, Drag-and-Drop state machine, and 8-column Telemetry Dashboard
│   └── audioProcessor.ts  # Web Audio API engine (decoding, DSP heuristics, auto-repair, encoding)
```

## Core Functionality

### 1. In-Browser Audio Processing (`audioProcessor.ts`)
The core processing relies on the native `window.AudioContext` to decode `.mp3`, `.wav`, and `.m4a` files entirely client-side. The file is piped through a deep heuristic engine running across 2048-sample chunks (~46.4ms frames):

**Advanced Feature Extraction & Auto-Repair Logic:**
- **Phase Detection & Salvage:** Calculates Pearson-like correlation between the L and R channels. If correlation `< -0.5`, the tracks are destructively fighting (Phase Inverted). The engine actively repairs this by tossing the corrupted Right channel and cloning the Left.
- **Continuous Energy (Silence%):** Calculates a moving Noise Floor to track the percentage of the file that drops below 15% of the track's Peak RMS. Music boasts continuous pads/energy (`Silence% < 30%`), whereas true human speech requires physiological gaps to breathe (`Silence% > 30%`).
- **Spectral Flatness (FFT):** Leverages a local Radix-2 Fast Fourier Transform to measure energy dispersion across bands. Broadband (Noisy) vs Tonal concentration.
- **ZCR Variance:** Tracks the variance of Zero-Crossing Rates to map out rapid rhythmic changes. 
- **Dynamics Vectors:** Computes Global Peak, Global RMS, and Crest Factor (`20 * log10(Peak/RMS)`) to catch Clipping (`> 0.99`) and Extreme Silence.

### 2. The User Interface (`App.tsx`)
A minimal, highly-reactive drag-and-drop zone acting as a two-step finite state machine:
- **Analyze Then Fix Workflow:** 
   1. User drops a track (`processing` state).
   2. The UI expands to reveal the Diagnostic Insight text and the 8-grid Telemetry display.
   3. If the track is "Admissible" (not pure digital silence), a "FIX AND DOWNLOAD" button appears authorizing the user to execute the repair schema.
- **8-Column Telemetry Matrix:** A responsive CSS grid displaying the mathematically exact outputs for: `Peak`, `RMS`, `Crest`, `ZCR-V`, `Correl`, `Flatness`, `Silence%`, and `Content`.

### 3. Native "Content" Diagnostics
Instead of using external AI endpoints, the application generates strictly programmed linguistic insights natively.
- **Music Rejection:** Voice ReGen is built explicitly for dialog. If the `Silence%` is `< 30%`, or the Flatness dictates melodic/synth energy, the system strictly outputs the `MUSIC` tag and warns the user: `"Voice ReGen ONLY works with dialog please."`
- **Quality Alerting:** If the track exhibits `Peak > 0.99` (Lossy clipping) or a high noise floor, it flags a caution but allows processing to continue.
- **Unsalvageable Lock-Out:** If extreme silence is detected (`Peak < 0.01`), the engine refuses downstream execution and locks the "Fix" button entirely.
