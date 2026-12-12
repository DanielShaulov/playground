/**
 * Vesper Tide — Pure Web Audio API DSP Sound Engine
 * Zero external audio files: storm rain/wind/surf ambience, dark cathedral
 * pipe-organ drone, boss pulse, and layered combat/bell/thunder synthesis.
 */

export function createAudioEngine(initialMuted = false) {
  let ctx = null;
  let muted = Boolean(initialMuted);
  let masterGain = null;
  let ambientStarted = false;

  let noiseLong = null;
  let noiseShort = null;

  // Ambient gain nodes
  let rainGain = null;
  let windGain = null;
  let surfGain = null;
  let organGain = null;
  let bossPulseGain = null;

  let currentZone = "courtyard";
  let currentStorm = 0.72;
  let currentBossActive = false;

  function ensureContext() {
    if (ctx) return true;
    const AC = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    try {
      ctx = new AC();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.85;
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      // Pre-bake 3.0s pink-ish loopable noise + 0.6s crisp white noise
      const lenLong = Math.floor(ctx.sampleRate * 3.0);
      noiseLong = ctx.createBuffer(1, lenLong, ctx.sampleRate);
      const dLong = noiseLong.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < lenLong; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.95 * b2 + w * 0.048;
        dLong[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.18) * 1.4));
      }

      const lenShort = Math.floor(ctx.sampleRate * 0.6);
      noiseShort = ctx.createBuffer(1, lenShort, ctx.sampleRate);
      const dShort = noiseShort.getChannelData(0);
      for (let i = 0; i < lenShort; i++) {
        dShort[i] = Math.random() * 2 - 1;
      }

      startAmbience();
      applyMix();
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function startAmbience() {
    if (!ctx || ambientStarted || !noiseLong) return;
    ambientStarted = true;
    const now = ctx.currentTime;

    // 1. Storm rain hiss
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseLong;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 2600;
    rainFilter.Q.value = 0.65;
    rainGain = ctx.createGain();
    rainGain.gain.value = 0.04;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(masterGain);
    rainSrc.start(now);

    // 2. Howling gothic wind (LFO-modulated bandpass)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseLong;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 420;
    windFilter.Q.value = 2.6;
    const windLfo = ctx.createOscillator();
    windLfo.type = "sine";
    windLfo.frequency.value = 0.16;
    const windLfoAmt = ctx.createGain();
    windLfoAmt.gain.value = 210;
    windLfo.connect(windLfoAmt);
    windLfoAmt.connect(windFilter.frequency);
    windGain = ctx.createGain();
    windGain.gain.value = 0.035;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    windSrc.start(now);
    windLfo.start(now);

    // 3. Dynamic ocean surf roar (LFO-modulated lowpass)
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = noiseLong;
    surfSrc.loop = true;
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = "lowpass";
    surfFilter.frequency.value = 210;
    const surfLfo = ctx.createOscillator();
    surfLfo.type = "sine";
    surfLfo.frequency.value = 0.11;
    const surfLfoAmt = ctx.createGain();
    surfLfoAmt.gain.value = 85;
    surfLfo.connect(surfLfoAmt);
    surfLfoAmt.connect(surfFilter.frequency);
    surfGain = ctx.createGain();
    surfGain.gain.value = 0.045;
    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(masterGain);
    surfSrc.start(now);
    surfLfo.start(now);

    // 4. Subtle dark cathedral pipe-organ chord drone (D2 - A2 - F3 warm lowpassed)
    const organFilter = ctx.createBiquadFilter();
    organFilter.type = "lowpass";
    organFilter.frequency.value = 440;
    organGain = ctx.createGain();
    organGain.gain.value = 0.018;
    organFilter.connect(organGain);
    organGain.connect(masterGain);

    const organNotes = [
      { freq: 73.42, type: "triangle", g: 0.48 }, // D2
      { freq: 110.0, type: "sine", g: 0.34 }, // A2
      { freq: 146.83, type: "triangle", g: 0.22 }, // D3
      { freq: 174.61, type: "sine", g: 0.18 }, // F3
    ];
    for (const n of organNotes) {
      const osc = ctx.createOscillator();
      osc.type = n.type;
      osc.frequency.value = n.freq;
      const ng = ctx.createGain();
      ng.gain.value = n.g;
      osc.connect(ng);
      ng.connect(organFilter);
      osc.start(now);
    }

    // 5. Boss rhythmic low sub-pulse (swells when inside Grand Nave boss encounter)
    const pulseOsc = ctx.createOscillator();
    pulseOsc.type = "sine";
    pulseOsc.frequency.value = 55.0;
    const pulseLfo = ctx.createOscillator();
    pulseLfo.type = "sine";
    pulseLfo.frequency.value = 1.15;
    const pulseLfoGain = ctx.createGain();
    pulseLfoGain.gain.value = 0.5;
    const pulseMod = ctx.createGain();
    pulseMod.gain.value = 0.5;
    pulseLfo.connect(pulseLfoGain);
    pulseLfoGain.connect(pulseMod.gain);
    bossPulseGain = ctx.createGain();
    bossPulseGain.gain.value = 0;

    pulseOsc.connect(pulseMod);
    pulseMod.connect(bossPulseGain);
    bossPulseGain.connect(masterGain);
    pulseOsc.start(now);
    pulseLfo.start(now);
  }

  function applyMix() {
    if (!ctx || !ambientStarted) return;
    const now = ctx.currentTime;
    const s = Math.max(0.1, Math.min(1.4, currentStorm));

    let rainLvl = 0.042 * s;
    let windLvl = 0.032 * s;
    let surfLvl = 0.055 * s;
    let organLvl = 0.016;
    let pulseLvl = 0.0;

    if (currentZone === "viaduct") {
      rainLvl = 0.052 * s;
      windLvl = 0.072 * s;
      surfLvl = 0.095 * s;
      organLvl = 0.018;
    } else if (currentZone === "nave") {
      rainLvl = 0.018 * s;
      windLvl = 0.022 * s;
      surfLvl = 0.028 * s;
      organLvl = 0.03;
      pulseLvl = currentBossActive ? 0.042 : 0.012;
    }

    rainGain?.gain.setTargetAtTime(rainLvl, now, 0.35);
    windGain?.gain.setTargetAtTime(windLvl, now, 0.35);
    surfGain?.gain.setTargetAtTime(surfLvl, now, 0.35);
    organGain?.gain.setTargetAtTime(organLvl, now, 0.45);
    bossPulseGain?.gain.setTargetAtTime(pulseLvl, now, 0.45);
  }

  function unlock() {
    if (!ensureContext()) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  }

  function setMuted(val) {
    muted = Boolean(val);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.04);
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  function setZoneMix(zone = "courtyard", stormIntensity = 0.75, bossActive = false) {
    currentZone = zone;
    currentStorm = stormIntensity;
    currentBossActive = Boolean(bossActive);
    applyMix();
  }

  // Low-level DSP helpers
  function playTone({
    freq = 220,
    endFreq = null,
    dur = 0.15,
    type = "triangle",
    gain = 0.12,
    attack = 0.004,
    delay = 0,
  }) {
    if (muted || !ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, freq), t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function playNoise({
    dur = 0.2,
    gain = 0.14,
    filterType = "bandpass",
    freq = 900,
    endFreq = null,
    Q = 1.2,
    delay = 0,
    longBuf = false,
  }) {
    if (muted || !ctx) return;
    const buf = longBuf ? noiseLong : noiseShort;
    if (!buf) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.Q.value = Q;
    flt.frequency.setValueAtTime(Math.max(40, freq), t);
    if (endFreq !== null) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(masterGain);
    src.start(t, Math.random() * 0.25);
    src.stop(t + dur + 0.02);
  }

  // Event synthesizers
  function playSplash(intensity = 1.0) {
    const s = Math.max(0.35, Math.min(1.6, intensity));
    playNoise({
      dur: 0.24 * s,
      gain: 0.12 * s,
      filterType: "bandpass",
      freq: 1150,
      endFreq: 340,
      Q: 0.9,
    });
    playTone({ freq: 240, endFreq: 420, dur: 0.07, type: "sine", gain: 0.04 * s, delay: 0.02 });
  }

  function playSlash(comboStep = 0) {
    const step = comboStep % 3;
    const baseFreq = step === 0 ? 780 : step === 1 ? 940 : 1180;
    playNoise({
      dur: step === 2 ? 0.22 : 0.16,
      gain: step === 2 ? 0.2 : 0.15,
      filterType: "bandpass",
      freq: baseFreq,
      endFreq: 260,
      Q: 1.5,
    });
    playTone({
      freq: step === 2 ? 290 : 220,
      endFreq: 95,
      dur: 0.12,
      type: "triangle",
      gain: 0.08,
    });
  }

  function playHit(heavy = false) {
    if (heavy) {
      playTone({ freq: 145, endFreq: 36, dur: 0.26, type: "sawtooth", gain: 0.22 });
      playTone({ freq: 92, endFreq: 32, dur: 0.3, type: "sine", gain: 0.24 });
      playNoise({ dur: 0.18, gain: 0.22, filterType: "lowpass", freq: 1100, endFreq: 180 });
    } else {
      playTone({ freq: 165, endFreq: 52, dur: 0.14, type: "triangle", gain: 0.16 });
      playNoise({ dur: 0.11, gain: 0.14, filterType: "bandpass", freq: 720, endFreq: 240, Q: 1.0 });
    }
  }

  function playParry() {
    // Crisp steel deflect clang + electric storm snap
    const partials = [
      { freq: 987.8, dur: 0.55, gain: 0.16, type: "triangle" },
      { freq: 1480.0, dur: 0.45, gain: 0.13, type: "sine" },
      { freq: 2217.5, dur: 0.36, gain: 0.09, type: "sine" },
      { freq: 3136.0, dur: 0.24, gain: 0.06, type: "triangle" },
    ];
    for (const p of partials) {
      playTone({
        freq: p.freq,
        endFreq: p.freq * 0.985,
        dur: p.dur,
        type: p.type,
        gain: p.gain,
        attack: 0.002,
      });
    }
    playNoise({ dur: 0.09, gain: 0.18, filterType: "highpass", freq: 1800, Q: 0.8 });
  }

  function playRiposte() {
    playTone({ freq: 180, endFreq: 38, dur: 0.42, type: "sawtooth", gain: 0.24 });
    playTone({
      freq: 587.3,
      endFreq: 1174.6,
      dur: 0.28,
      type: "triangle",
      gain: 0.14,
      delay: 0.01,
    });
    playTone({ freq: 880.0, endFreq: 1760.0, dur: 0.34, type: "sine", gain: 0.11, delay: 0.025 });
    playNoise({ dur: 0.32, gain: 0.22, filterType: "bandpass", freq: 1400, endFreq: 320 });
  }

  function playDash() {
    playNoise({ dur: 0.18, gain: 0.14, filterType: "bandpass", freq: 1600, endFreq: 420, Q: 1.4 });
    playTone({ freq: 280, endFreq: 120, dur: 0.14, type: "sine", gain: 0.07 });
  }

  function playCleave() {
    playNoise({ dur: 0.36, gain: 0.22, filterType: "bandpass", freq: 1450, endFreq: 210, Q: 1.2 });
    playTone({ freq: 220, endFreq: 55, dur: 0.34, type: "sawtooth", gain: 0.18 });
    playTone({ freq: 440, endFreq: 880, dur: 0.22, type: "triangle", gain: 0.11 });
    playTone({ freq: 659.25, endFreq: 1318.5, dur: 0.25, type: "sine", gain: 0.08, delay: 0.03 });
  }

  function playFlask() {
    // Shimmering cerulean chalice heal chime
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((f, idx) => {
      playTone({ freq: f, dur: 0.42, type: "sine", gain: 0.09, delay: idx * 0.055 });
    });
    playNoise({ dur: 0.16, gain: 0.06, filterType: "bandpass", freq: 1400, endFreq: 2200, Q: 1.8 });
  }

  function playPillarShatter() {
    playTone({ freq: 110, endFreq: 28, dur: 0.45, type: "sawtooth", gain: 0.24 });
    playNoise({
      dur: 0.48,
      gain: 0.24,
      filterType: "lowpass",
      freq: 1200,
      endFreq: 160,
      longBuf: true,
    });
    // Tumbling masonry secondary clatter
    playNoise({
      dur: 0.24,
      gain: 0.16,
      filterType: "bandpass",
      freq: 620,
      endFreq: 220,
      delay: 0.11,
    });
    playNoise({
      dur: 0.22,
      gain: 0.13,
      filterType: "bandpass",
      freq: 480,
      endFreq: 180,
      delay: 0.22,
    });
    playTone({ freq: 88, endFreq: 42, dur: 0.22, type: "triangle", gain: 0.14, delay: 0.13 });
  }

  function playBellToll() {
    // Authentic cathedral bronze bell inharmonic partials around D3 (146.83 Hz)
    const f0 = 146.83;
    const partials = [
      { ratio: 0.5, dur: 3.6, gain: 0.16 },
      { ratio: 1.0, dur: 3.1, gain: 0.18 },
      { ratio: 1.189, dur: 2.6, gain: 0.12 },
      { ratio: 1.5, dur: 2.1, gain: 0.09 },
      { ratio: 2.0, dur: 1.8, gain: 0.1 },
      { ratio: 2.52, dur: 1.2, gain: 0.06 },
      { ratio: 3.01, dur: 0.9, gain: 0.045 },
    ];
    for (const p of partials) {
      playTone({ freq: f0 * p.ratio, dur: p.dur, type: "sine", gain: p.gain, attack: 0.003 });
    }
    playNoise({ dur: 0.08, gain: 0.12, filterType: "bandpass", freq: 1650, Q: 2.5 });
  }

  function playThunder() {
    // Immediate crack + rolling cathedral thunder decay
    playNoise({ dur: 0.16, gain: 0.22, filterType: "bandpass", freq: 1350, endFreq: 320 });
    playNoise({
      dur: 1.55,
      gain: 0.24,
      filterType: "lowpass",
      freq: 480,
      endFreq: 68,
      delay: 0.06,
      longBuf: true,
    });
    playTone({ freq: 64, endFreq: 28, dur: 1.1, type: "triangle", gain: 0.14, delay: 0.05 });
  }

  function playBrazierKindle() {
    playNoise({ dur: 0.34, gain: 0.16, filterType: "bandpass", freq: 480, endFreq: 1450, Q: 1.1 });
    playTone({ freq: 293.66, dur: 0.65, type: "triangle", gain: 0.1 });
    playTone({ freq: 440.0, dur: 0.72, type: "sine", gain: 0.09, delay: 0.06 });
    playTone({ freq: 587.33, dur: 0.85, type: "sine", gain: 0.08, delay: 0.12 });
  }

  function playSurgeHorn() {
    // Deep oceanic warning horn before Storm Viaduct Tidal Surge wave
    playTone({
      freq: 65.41,
      endFreq: 61.74,
      dur: 1.35,
      type: "sawtooth",
      gain: 0.13,
      attack: 0.18,
    });
    playTone({ freq: 98.0, endFreq: 92.5, dur: 1.3, type: "triangle", gain: 0.11, attack: 0.18 });
    playNoise({
      dur: 1.2,
      gain: 0.12,
      filterType: "lowpass",
      freq: 280,
      endFreq: 130,
      longBuf: true,
    });
  }

  function playVictory() {
    // Solemn triumphant D major resolution chord + cathedral bell shimmer
    const chord = [146.83, 220.0, 293.66, 369.99, 440.0, 587.33];
    chord.forEach((f, idx) => {
      playTone({
        freq: f,
        dur: 2.2,
        type: idx < 2 ? "triangle" : "sine",
        gain: 0.085,
        attack: 0.06,
        delay: idx * 0.07,
      });
    });
    playBellToll();
  }

  return {
    unlock,
    get muted() {
      return muted;
    },
    isMuted: () => muted,
    setMuted,
    toggleMute,
    setZoneMix,
    playSplash,
    playSlash,
    playHit,
    playParry,
    playRiposte,
    playDash,
    playCleave,
    playFlask,
    playPillarShatter,
    playBellToll,
    playThunder,
    playBrazierKindle,
    playSurgeHorn,
    playVictory,
  };
}
