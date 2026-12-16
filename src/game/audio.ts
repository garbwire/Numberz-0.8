/**
 * Sound for Numberz (v0.4). Everything is made in code with the browser's Web Audio API:
 * no sound files, nothing to buy or license.
 *
 *  - Sound effects: short retro "digital" blips (place, delete, connect, stream live, level, stage,
 *    refused, corner unlock, tip). v0.9: a startup chime when a game begins, a power-up sweep the first time the CPU
 *    switches on, and for a stage's final stream a rising build-up (through the hold) that ends in a big payoff.
 *  - Music: a soft ambient loop. A slow pad, a gentle arpeggio with an echo, and a "rain" texture
 *    (faint filtered noise plus random high droplet pings, like falling digits).
 *
 * Browsers only allow sound after the player clicks or presses a key, so nothing plays until unlock().
 */
export type Sfx = 'place' | 'trace' | 'delete' | 'connect' | 'live' | 'level' | 'stage' | 'error' | 'unlock' | 'tip' | 'click' | 'notice' | 'rotate'
  | 'startup' | 'powerup' | 'buildup' | 'payoff' | 'warp'; // v0.9: game start, CPU first power-up, a stage's final stream (build-up → payoff), wormhole

const A_MINOR = [0, 3, 5, 7, 10]; // minor pentatonic steps
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const n2 = midi;
// chord roots (A minor, F, C, G) and their tones as MIDI numbers
const CHORDS = [[57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67]];
const STEP = 60 / 84 / 2; // eighth notes at 84 BPM

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private echo!: DelayNode;
  private noise!: AudioBuffer;
  private nextT = 0;
  private step = 0;
  private timer = 0;
  private last = new Map<string, number>();
  private vol = { music: 0.45, sfx: 0.7, muted: false };

  get started(): boolean { return !!this.ctx; }
  /** Every effect asked for, newest last (the play-test reads it; muted ones are marked). */
  readonly played: string[] = [];
  private riser: { o: OscillatorNode[]; g: GainNode } | null = null;

  /** Call from a click / key handler: creates the audio engine and starts the music. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    // echo for the arpeggio (dotted eighth, soft feedback)
    this.echo = ctx.createDelay(2);
    this.echo.delayTime.value = STEP * 1.5;
    const fb = ctx.createGain(); fb.gain.value = 0.33;
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    this.echo.connect(fb); fb.connect(this.echo); this.echo.connect(wet); wet.connect(this.musicBus);
    // 2 seconds of white noise, reused for the rain bed and for effects
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // rain bed: very quiet band-passed noise, slowly breathing
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 0.6;
    const rg = ctx.createGain(); rg.gain.value = 0.018;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lg = ctx.createGain(); lg.gain.value = 0.008;
    lfo.connect(lg); lg.connect(rg.gain); lfo.start();
    src.connect(bp); bp.connect(rg); rg.connect(this.musicBus); src.start();
    this.apply(this.vol.music, this.vol.sfx, this.vol.muted);
    this.nextT = ctx.currentTime + 0.3;
    this.timer = window.setInterval(() => this.schedule(), 60);
  }

  /** Volumes 0..1 and mute. Safe to call before unlock (remembered). */
  apply(music: number, sfx: number, muted: boolean) {
    this.vol = { music, sfx, muted };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : 1, t, 0.05);
    this.musicBus.gain.setTargetAtTime(music * music * 0.9, t, 0.1); // squared: sliders feel more even
    this.sfxBus.gain.setTargetAtTime(sfx * sfx, t, 0.05);
  }

  // ------------------------------------------------------------ music
  private schedule() {
    const ctx = this.ctx!;
    if (this.nextT < ctx.currentTime - 0.5) this.nextT = ctx.currentTime + 0.05; // tab was asleep
    while (this.nextT < ctx.currentTime + 0.25) {
      this.musicStep(this.step, this.nextT);
      this.step++;
      this.nextT += STEP;
    }
  }
  private musicStep(i: number, t: number) {
    const bar = Math.floor(i / 16) % CHORDS.length; // a chord every 2 bars
    const chord = CHORDS[bar];
    if (i % 16 === 0) this.pad(chord, t, STEP * 16);
    // arpeggio: up through the chord over two octaves, skipping a few beats so it breathes
    const pattern = [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 1, 3, 2, 4, 3, 1];
    if (!(i % 32 >= 28 && i % 2 === 1)) {
      const k = pattern[i % 16];
      const n = chord[k % 4] + 12 + (k >= 4 ? 12 : 0);
      this.pluck(midi(n), t, i % 4 === 0 ? 0.05 : 0.035);
    }
    // digital rain droplets: random high pentatonic pings, panned around
    if (Math.random() < 0.3) {
      const n = 81 + A_MINOR[Math.floor(Math.random() * 5)] + 12 * Math.floor(Math.random() * 2);
      this.droplet(midi(n), t + Math.random() * STEP);
    }
  }
  private pad(chord: number[], t: number, len: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650; lp.Q.value = 0.5;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 1.6);
    g.gain.setValueAtTime(0.05, t + len - 0.2);
    g.gain.linearRampToValueAtTime(0, t + len + 1.4);
    lp.connect(g); g.connect(this.musicBus);
    for (const n of chord.slice(0, 3)) for (const det of [-7, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = midi(n - 12); o.detune.value = det;
      const og = ctx.createGain(); og.gain.value = 0.18;
      o.connect(og); og.connect(lp);
      o.start(t); o.stop(t + len + 1.5);
    }
  }
  private pluck(f: number, t: number, level: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = f * 2;
    const g2 = ctx.createGain(); g2.gain.value = 0.12;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.55);
    o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g);
    g.connect(this.musicBus); g.connect(this.echo);
    o.start(t); o2.start(t); o.stop(t + 0.6); o2.stop(t + 0.6);
  }
  private droplet(f: number, t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.94, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.022, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
    const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - 0.8;
    o.connect(g); g.connect(p); p.connect(this.musicBus); p.connect(this.echo);
    o.start(t); o.stop(t + 0.2);
  }

  // ------------------------------------------------------------ effects
  private tone(f: number, dur: number, type: OscillatorType, level: number, at = 0, slideTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(lp); lp.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  }
  private hiss(dur: number, freq: number, level: number, at = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxBus);
    src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }

  /** Play an effect (quietly rate-limited so a long drag or a jam doesn't machine-gun). */
  play(name: Sfx) {
    if (this.played.length > 200) this.played.splice(0, 100);
    this.played.push(this.vol.muted ? `${name}:muted` : name);
    if (name === 'payoff' || name === 'stage') this.stopRiser(name === 'payoff');
    if (!this.ctx || this.vol.muted) return;
    const now = performance.now();
    const gap = { trace: 45, error: 450, place: 40, delete: 50, live: 150, click: 30, rotate: 60 }[name as string] ?? 0;
    if (now - (this.last.get(name) ?? -1e9) < gap) return;
    this.last.set(name, now);
    const n = (m: number) => midi(m);
    switch (name) {
      case 'click': this.tone(1500, 0.03, 'square', 0.04); break;
      case 'trace': this.tone(1250 + Math.random() * 200, 0.035, 'square', 0.035); break;
      case 'place': this.tone(520, 0.07, 'square', 0.09, 0, 780); this.hiss(0.04, 6000, 0.05); break;
      case 'rotate': this.tone(700, 0.06, 'triangle', 0.09, 0, 980); break;
      case 'delete': this.tone(320, 0.14, 'sawtooth', 0.08, 0, 80); this.hiss(0.1, 1800, 0.08); break;
      case 'connect': this.tone(n(81), 0.06, 'triangle', 0.1); this.tone(n(88), 0.1, 'triangle', 0.1, 0.055); break;
      case 'live': [76, 81, 88].forEach((m, i) => this.tone(n(m), 0.14, 'sine', 0.12, i * 0.07)); break;
      case 'level': [69, 72, 76, 81].forEach((m, i) => this.tone(n(m), 0.2, 'triangle', 0.12, i * 0.09)); break;
      case 'stage':
        [57, 64, 69].forEach((m) => this.tone(n(m), 1.4, 'triangle', 0.08, 0));
        [69, 72, 76, 79, 81, 84, 88, 93].forEach((m, i) => this.tone(n(m), 0.3, 'square', 0.05, 0.1 + i * 0.08));
        break;
      case 'error': this.tone(150, 0.2, 'square', 0.08, 0, 110); this.tone(112, 0.24, 'square', 0.06, 0.09, 90); break;
      case 'unlock':
        for (let i = 0; i < 7; i++) this.tone(n(84 + A_MINOR[i % 5] + (i >= 5 ? 12 : 0)), 0.18, 'sine', 0.08, i * 0.05);
        this.hiss(0.5, 8000, 0.04, 0.05);
        break;
      case 'tip': this.tone(n(84), 0.6, 'sine', 0.09); this.tone(n(91), 0.7, 'sine', 0.06, 0.12); break;
      case 'startup': {
        // boot chime: a low hum swelling up, a quick ascending data chirp, then a soft bright chord
        this.tone(n(45), 1.1, 'sawtooth', 0.05, 0, n(57));
        this.hiss(0.5, 2500, 0.05, 0.05);
        [57, 64, 69, 76].forEach((m, i) => this.tone(n(m), 0.09, 'square', 0.05, 0.25 + i * 0.06));
        [69, 76, 81].forEach((m) => this.tone(n(m), 1.3, 'sine', 0.07, 0.55));
        break;
      }
      case 'powerup': {
        // the CPU powering on: a rising sweep, a "clunk", then a wide major chord with a shimmer
        this.tone(80, 0.9, 'sawtooth', 0.09, 0, 640);
        this.tone(120, 0.9, 'square', 0.04, 0, 960);
        this.hiss(0.8, 4000, 0.06, 0.1);
        this.tone(n(33), 0.35, 'sine', 0.22, 0.9, n(28));
        [57, 61, 64, 69, 73, 76].forEach((m) => this.tone(n(m), 1.8, 'triangle', 0.06, 0.95));
        for (let i = 0; i < 8; i++) this.tone(n(88 + A_MINOR[i % 5] + (i >= 5 ? 12 : 0)), 0.2, 'sine', 0.05, 1.0 + i * 0.06);
        break;
      }
      case 'buildup': this.startRiser(); break;
      case 'payoff': {
        // big finish: a boom, a fanfare run, a held wide chord and a sparkle tail
        this.tone(n(33), 0.9, 'sine', 0.3, 0, n(24));
        this.hiss(0.9, 1200, 0.12);
        this.hiss(1.4, 9000, 0.05, 0.1);
        [57, 64, 69, 73, 76, 81].forEach((m) => this.tone(n(m), 2.6, 'triangle', 0.07, 0.05));
        [57, 64, 69, 76, 81, 88, 93].forEach((m, i) => this.tone(n(m), 0.22, 'square', 0.06, 0.1 + i * 0.07));
        [45, 52, 57].forEach((m) => this.tone(n(m), 2.8, 'sawtooth', 0.035, 0.6));
        for (let i = 0; i < 12; i++) this.tone(n(93 + A_MINOR[i % 5] + (i % 2) * 12), 0.25, 'sine', 0.04, 0.7 + i * 0.09);
        break;
      }
      case 'warp': this.tone(1400, 0.16, 'sine', 0.06, 0, 300); this.tone(300, 0.16, 'sine', 0.05, 0.05, 1400); break;
      case 'notice': this.tone(n(79), 0.16, 'triangle', 0.1); this.tone(n(74), 0.24, 'triangle', 0.1, 0.13); break;
    }
  }

  /**
   * v1.2.2: the opening draw-out tick. A soft, short sine "tick" that slides slightly upward, pitched higher as the
   * digits fill in (progress 0..1 climbs a minor-pentatonic ladder). Quiet, rounded (low-passed), and no more than one
   * every 85 ms so many squares appearing together never turn into a rattle. Goes through the effects volume and mute;
   * silent until the browser lets sound start (first click / key).
   */
  drawTick(progress: number) {
    if (this.played.length > 200) this.played.splice(0, 100);
    this.played.push(this.vol.muted ? 'drawtick:muted' : 'drawtick');
    if (!this.ctx || this.vol.muted || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - (this.last.get('drawtick') ?? -1e9) < 85) return;
    this.last.set('drawtick', now);
    const ctx = this.ctx;
    const ladder = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
    const k = Math.max(0, Math.min(1, progress));
    const step = ladder[Math.min(ladder.length - 1, Math.floor(k * ladder.length))];
    const f = midi(72 + step) * (0.995 + Math.random() * 0.01);
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.06, t + 0.05);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0004, t + 0.11);
    o.connect(lp); lp.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.13);
  }

  /**
   * A stage's final stream went live: a rising build-up that lasts through the hold (about `secs` seconds).
   * It ends in the payoff when the stage completes, or fades out if a stream breaks first (stopRiser).
   */
  private startRiser(secs = 5) {
    const ctx = this.ctx!;
    this.stopRiser(false);
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + secs);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(5000, t + secs);
    lp.connect(g); g.connect(this.sfxBus);
    const o: OscillatorNode[] = [];
    for (const [f, type] of [[110, 'sawtooth'], [165, 'sawtooth'], [220, 'square']] as [number, OscillatorType][]) {
      const x = ctx.createOscillator(); x.type = type;
      x.frequency.setValueAtTime(f, t); x.frequency.exponentialRampToValueAtTime(f * 4, t + secs);
      x.connect(lp); x.start(t); x.stop(t + secs + 3);
      o.push(x);
    }
    // a ticking pulse that speeds up
    for (let k = 0, at = 0; at < secs; k++) { this.tone(n2(81 + (k % 3) * 2), 0.05, 'square', 0.04, at); at += Math.max(0.08, 0.5 - k * 0.03); }
    this.riser = { o, g };
  }
  /** End the build-up: cut straight into the payoff, or fade it out (a stream broke during the hold). */
  stopRiser(cut = false) {
    if (!this.riser || !this.ctx) { this.riser = null; return; }
    const t = this.ctx.currentTime;
    this.riser.g.gain.cancelScheduledValues(t);
    this.riser.g.gain.setTargetAtTime(0, t, cut ? 0.02 : 0.25);
    for (const o of this.riser.o) { try { o.stop(t + (cut ? 0.1 : 1.2)); } catch { /* already stopped */ } }
    this.riser = null;
  }
  get riserOn(): boolean { return !!this.riser; }

  stop() { if (this.timer) clearInterval(this.timer); void this.ctx?.close(); this.ctx = null; }
}
