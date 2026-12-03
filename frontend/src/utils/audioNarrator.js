// Hybrid Chain-of-Events Audio Narrator + Zero-Slowdown Death Note L Voice Changer
// Strictly 2 voices:
//   1. Bella (Pre-rendered): Instant playback from backend Kokoro-82M OGG + exact cue points
//   2. Rosie (KittenTTS 0.8 Nano): Fast ~25MB client-side ONNX WASM neural voice (+10% crisp pace)

export const VOICE_OPTIONS = [
  { id: 'bella_backend', label: 'Bella (Pre-rendered)', mode: 'backend' },
  { id: 'rosie_kitten', label: 'Rosie (KittenTTS Nano)', mode: 'kitten' },
];

const ROSIE_SPEED = 1.12; // +10% brisker than default for crisp intelligence briefing pace

class HybridChainNarrator {
  constructor() {
    this.worker = null;
    this.workerFailed = false;
    this.reqId = 0;
    this.pending = new Map();
    this.inFlightTexts = new Map();
    this.statusListeners = new Set();

    this.audioCtx = null;
    this.analyser = null;
    this.activeNodes = [];
    this.cancelCurrent = null;
    this.playbackToken = 0;

    this.pcmCache = new Map();
    this.decodedUrlCache = new Map();
  }

  _ensureWorker() {
    if (this.workerFailed) return null;
    if (this.worker) return this.worker;

    try {
      const worker = new Worker(
        new URL('../workers/kittenWorker.js', import.meta.url),
        { type: 'module' }
      );

      worker.onmessage = (event) => {
        const msg = event.data || {};
        if (msg.type === 'status') {
          this.statusListeners.forEach((fn) => fn(msg.message));
          return;
        }
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);

        if (msg.type === 'audio') {
          entry.resolve({ audio: msg.audio, sampleRate: msg.sampleRate || 24000 });
        } else {
          entry.reject(new Error(msg.error || 'KittenTTS synthesis failed'));
        }
      };

      worker.onerror = (err) => {
        const detail = err?.message || 'Worker script error';
        console.error('KittenTTS worker error:', err);
        this.statusListeners.forEach((fn) => fn(`KittenTTS error: ${detail}`));
        this.workerFailed = true;
        this.pending.forEach((entry) => entry.reject(new Error(detail)));
        this.pending.clear();
        this.inFlightTexts.clear();
        this.worker = null;
      };

      this.worker = worker;
      return worker;
    } catch (err) {
      console.warn('Unable to start KittenTTS worker:', err);
      this.workerFailed = true;
      return null;
    }
  }

  unlockAudio() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new Ctx();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.72;
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  getAnalyser() {
    return this.analyser;
  }

  async _fetchAudioBuffer(url) {
    if (this.decodedUrlCache.has(url)) {
      return this.decodedUrlCache.get(url);
    }
    const ctx = this.unlockAudio();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading audio`);
    const arrayBuf = await res.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    this.decodedUrlCache.set(url, audioBuffer);
    return audioBuffer;
  }

  async prefetchUrl(url) {
    if (!url || this.decodedUrlCache.has(url)) return;
    try {
      await this._fetchAudioBuffer(url);
    } catch {
      // silent prefetch
    }
  }

  async _synthesizeKittenPCM(text, voice = 'Rosie', onStatus) {
    const cacheKey = `kitten::${voice}::${ROSIE_SPEED}::${text}`;
    if (this.pcmCache.has(cacheKey)) {
      return this.pcmCache.get(cacheKey);
    }
    if (this.inFlightTexts.has(cacheKey)) {
      return this.inFlightTexts.get(cacheKey);
    }

    const worker = this._ensureWorker();
    if (!worker) return null;

    if (onStatus) this.statusListeners.add(onStatus);
    const id = ++this.reqId;

    const promise = (async () => {
      try {
        const result = await new Promise((resolve, reject) => {
          this.pending.set(id, { resolve, reject });
          worker.postMessage({ type: 'synthesize', id, text, voice, speed: ROSIE_SPEED });
        });
        this.pcmCache.set(cacheKey, result);
        return result;
      } catch (err) {
        console.warn('KittenTTS synthesis error:', err);
        return null;
      } finally {
        this.inFlightTexts.delete(cacheKey);
        if (onStatus) this.statusListeners.delete(onStatus);
      }
    })();

    this.inFlightTexts.set(cacheKey, promise);
    return promise;
  }

  prefetchKittenText(text, voice = 'Rosie') {
    if (!text?.trim() || this.workerFailed) return;
    const cacheKey = `kitten::${voice}::${ROSIE_SPEED}::${text}`;
    if (this.pcmCache.has(cacheKey) || this.inFlightTexts.has(cacheKey)) return;
    // Fire-and-forget background synthesis so the next event is ready with 0ms delay
    this._synthesizeKittenPCM(text, voice).catch(() => {});
  }

  /**
   * Build the Web Audio playback graph for an AudioBuffer:
   * - roboticEnabled = false: 100% pure untouched dry audio at exact 1.0x speed.
   * - roboticEnabled = true:  Zero-slowdown Death Note L laptop voice-changer DSP:
   *     * Keeps playbackRate = 1.0 and detune = 0 (exact same tempo, zero slowdown!)
   *     * Dual-tap metallic comb resonator (5.2ms + 8.1ms) for synthetic vocoder/voice-changer timbre
   *     * Warm low-register chest resonance (+3.5dB @ 190Hz) + intercom bandpass (260Hz–3800Hz)
   *     * +5dB consonant presence boost @ 1.7kHz for razor-sharp intelligibility
   *     * Subtle 36Hz carrier AM (15%) + tight deadpan DynamicsCompressor
   */
  _playAudioBuffer(audioBuffer, { roboticEnabled, token, onProgress }) {
    const ctx = this.unlockAudio();

    return new Promise((resolve) => {
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.96;
      masterGain.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      const now = ctx.currentTime + 0.015;
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      // Strict 1.0x speed for both natural and L Voice modes
      source.playbackRate.value = 1.0;
      source.detune.value = 0;
      const startedNodes = [source];

      if (roboticEnabled) {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 260;
        hp.Q.value = 0.85;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3800;
        lp.Q.value = 0.85;

        const chest = ctx.createBiquadFilter();
        chest.type = 'peaking';
        chest.frequency.value = 190;
        chest.Q.value = 1.0;
        chest.gain.value = 3.5;

        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 1700;
        presence.Q.value = 1.25;
        presence.gain.value = 5.0;

        // Dual metallic comb resonator (synthetic L voice-changer timbre at exact 1.0x speed)
        const combDry = ctx.createGain();
        combDry.gain.value = 0.68;

        const combDelayA = ctx.createDelay(0.05);
        combDelayA.delayTime.value = 0.0052;
        const combFbA = ctx.createGain();
        combFbA.gain.value = 0.48;
        const combWetA = ctx.createGain();
        combWetA.gain.value = 0.42;

        const combDelayB = ctx.createDelay(0.05);
        combDelayB.delayTime.value = 0.0081;
        const combWetB = ctx.createGain();
        combWetB.gain.value = 0.24;

        const combSum = ctx.createGain();
        combSum.gain.value = 1.0;

        // Subtle 36Hz electronic carrier modulation
        const amGain = ctx.createGain();
        amGain.gain.value = 0.92;

        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = 36;
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = 0.15;

        lfo.connect(lfoDepth);
        lfoDepth.connect(amGain.gain);
        lfo.start(now);
        startedNodes.push(lfo);

        // Flat deadpan conference-speaker compressor
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -22;
        comp.knee.value = 10;
        comp.ratio.value = 6.5;
        comp.attack.value = 0.004;
        comp.release.value = 0.12;

        const makeup = ctx.createGain();
        makeup.gain.value = 1.3;

        source.connect(hp);
        hp.connect(lp);
        lp.connect(chest);
        chest.connect(presence);

        presence.connect(combDry);
        combDry.connect(combSum);

        presence.connect(combDelayA);
        combDelayA.connect(combFbA);
        combFbA.connect(combDelayA);
        combDelayA.connect(combWetA);
        combWetA.connect(combSum);

        presence.connect(combDelayB);
        combDelayB.connect(combWetB);
        combWetB.connect(combSum);

        combSum.connect(amGain);
        amGain.connect(comp);
        comp.connect(makeup);
        makeup.connect(masterGain);
      } else {
        source.connect(masterGain);
      }

      source.start(now);
      this.activeNodes = startedNodes;

      let rafId = null;
      const totalBufferMs = audioBuffer.duration * 1000;
      const trackProgress = () => {
        if (settled) return;
        const elapsedMs = Math.min(totalBufferMs, Math.max(0, (ctx.currentTime - now) * 1000));
        onProgress?.(elapsedMs, totalBufferMs);
        rafId = window.requestAnimationFrame(trackProgress);
      };
      if (onProgress) {
        rafId = window.requestAnimationFrame(trackProgress);
      }

      let settled = false;
      const finish = (cancelled) => {
        if (settled) return;
        settled = true;
        if (rafId) window.cancelAnimationFrame(rafId);
        startedNodes.forEach((node) => {
          try {
            node.onended = null;
            node.stop();
          } catch {
            // already stopped
          }
          try {
            node.disconnect();
          } catch {
            // ignore
          }
        });
        if (this.activeNodes === startedNodes) this.activeNodes = [];
        if (this.cancelCurrent === stopFn) this.cancelCurrent = null;
        resolve({ cancelled });
      };

      const stopFn = () => finish(true);
      this.cancelCurrent = stopFn;

      source.onended = () => {
        finish(token !== this.playbackToken);
      };
    });
  }

  /**
   * Play a pre-rendered backend Bella track + drive unified summary subtitles & 3-stage map choreography.
   */
  async playPreRenderedUnified(audioUrl, fullText, { robotic = false, onTimeline, onStatus } = {}) {
    this.unlockAudio();
    this.stop();
    const myToken = ++this.playbackToken;

    if (!audioUrl) return { cancelled: false, skipped: true };

    onStatus?.('Loading Bella audio…');
    let audioBuffer;
    try {
      audioBuffer = await this._fetchAudioBuffer(audioUrl);
    } catch (err) {
      console.warn('Pre-rendered audio fetch failed:', err);
      onStatus?.('Audio unavailable');
      return { cancelled: false, error: true };
    }
    if (myToken !== this.playbackToken) return { cancelled: true };

    onStatus?.(robotic ? 'Bella · L Voice' : 'Bella · Natural');

    return this._playAudioBuffer(audioBuffer, {
      roboticEnabled: robotic,
      token: myToken,
      onProgress: (elapsedMs, totalMs) => {
        if (myToken !== this.playbackToken) return;
        const ratio = Math.max(0, Math.min(1, elapsedMs / Math.max(1, totalMs)));
        onTimeline?.({ ratio, text: fullText });
      },
    });
  }

  /**
   * Synthesize & play the unified event summary as ONE seamless clip with Rosie (KittenTTS 0.8 Nano),
   * while driving the 3-stage graph choreography and typewriter subtitles continuously across playback.
   */
  async playKittenUnified(fullText, { voice = 'Rosie', robotic = false, onTimeline, onStatus } = {}) {
    this.unlockAudio();
    this.stop();
    const myToken = ++this.playbackToken;

    const cleanText = (fullText || '').trim();
    if (!cleanText) return { cancelled: false, skipped: true };

    const pcm = await this._synthesizeKittenPCM(cleanText, voice, onStatus);
    if (myToken !== this.playbackToken) return { cancelled: true };
    if (!pcm) {
      onStatus?.('KittenTTS unavailable');
      return { cancelled: false, error: true };
    }

    const ctx = this.unlockAudio();
    const audioBuffer = ctx.createBuffer(1, pcm.audio.length, pcm.sampleRate);
    audioBuffer.copyToChannel(pcm.audio, 0);

    onStatus?.(robotic ? `${voice} · L Voice` : `${voice} · Natural`);
    onTimeline?.({ ratio: 0, text: cleanText });

    return this._playAudioBuffer(audioBuffer, {
      roboticEnabled: robotic,
      token: myToken,
      onProgress: (elapsedMs, totalMs) => {
        if (myToken !== this.playbackToken) return;
        const ratio = Math.max(0, Math.min(1, elapsedMs / Math.max(1, totalMs)));
        onTimeline?.({ ratio, text: cleanText });
      },
    });
  }

  stop() {
    this.playbackToken += 1;
    if (this.cancelCurrent) {
      const fn = this.cancelCurrent;
      this.cancelCurrent = null;
      fn();
    }
  }
}

export const audioNarrator = new HybridChainNarrator();
