// Procedural audio for 기체섬 대모험: original songs, SFX and character babble voices.
const NOTE = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const midi = (s) => {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(s);
  if (!m) return null;
  return NOTE[m[1]] + (parseInt(m[2], 10) + 1) * 12;
};
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// parse "E5 . G5 . - ." : one token per step, '.' extends, '-' rest
function parse(str) {
  const ev = [];
  const toks = str.replace(/\|/g, ' ').trim().split(/\s+/);
  let cur = null;
  toks.forEach((t, i) => {
    if (t === '.') {
      if (cur) cur.len++;
      return;
    }
    cur = null;
    if (t === '-') return;
    const notes = t.split('+').map(midi).filter((x) => x !== null);
    if (notes.length) {
      cur = { step: i, notes, len: 1 };
      ev.push(cur);
    }
  });
  return { ev, steps: toks.length };
}
// chord track helper: chord names per bar -> pluck arpeggio events
const CH = { C: [0, 4, 7], Cm: [0, 3, 7], D: [2, 6, 9], Dm: [2, 5, 9], E: [4, 8, 11], Em: [4, 7, 11], F: [5, 9, 12], G: [7, 11, 14], Gm: [7, 10, 14], A: [9, 13, 16], Am: [9, 12, 16], Bb: [10, 14, 17], Bdim: [11, 14, 17] };
function chordTrack(chords, stepsPerBar, base, pattern) {
  const ev = [];
  chords.forEach((c, b) => {
    const tones = CH[c];
    pattern.forEach((p, k) => {
      if (p == null) return;
      ev.push({ step: b * stepsPerBar + k, notes: [base + tones[p % 3] + (p >= 3 ? 12 : 0)], len: 1 });
    });
  });
  return { ev, steps: chords.length * stepsPerBar };
}
function bassTrack(chords, stepsPerBar, base, pattern) {
  const ev = [];
  chords.forEach((c, b) => {
    const root = CH[c][0];
    const fifth = CH[c][2];
    pattern.forEach((p, k) => {
      if (p == null) return;
      const n = p === 0 ? root : p === 1 ? fifth - 12 : root + 12;
      ev.push({ step: b * stepsPerBar + k, notes: [base + n], len: p === 0 ? 2 : 1 });
    });
  });
  return { ev, steps: chords.length * stepsPerBar };
}
function drumTrack(bars, stepsPerBar, pat) {
  const ev = [];
  for (let b = 0; b < bars; b++) {
    for (const [k, kind] of pat) ev.push({ step: b * stepsPerBar + k, drum: kind });
  }
  return { ev, steps: bars * stepsPerBar };
}

function buildSongs() {
  const S = {};
  // ---- 2: field (overworld) ----
  {
    const mel =
      'E5 . G5 . C6 . . B5 | A5 . G5 . E5 . . . | F5 . A5 . D6 . . C6 | B5 . A5 . G5 . . . | ' +
      'E5 . G5 . C6 . E6 . | D6 . C6 . A5 . G5 . | F5 . E5 . D5 . G5 . | C5 . . . - . . . | ' +
      'A5 . . G5 A5 . C6 . | G5 . . E5 G5 . . . | F5 . . E5 F5 . A5 . | G5 . . . - . D5 . | ' +
      'A5 . . G5 A5 . C6 . | D6 . . C6 B5 . G5 . | C6 . B5 . A5 . B5 . | C6 . . . - . . .';
    const chords = ['C', 'Am', 'Dm', 'G', 'C', 'Am', 'F', 'C', 'F', 'C', 'Dm', 'G', 'F', 'G', 'Am', 'C'];
    S[2] = {
      bpm: 118,
      tracks: [
        { inst: 'lead', ...parse(mel), vol: 0.22 },
        { inst: 'pluck', ...chordTrack(chords, 8, 60, [null, 0, null, 1, null, 2, null, 1]), vol: 0.12 },
        { inst: 'bass', ...bassTrack(chords, 8, 36, [0, null, null, null, 1, null, null, null]), vol: 0.28 },
        { inst: 'drum', ...drumTrack(16, 8, [[0, 'k'], [2, 'h'], [4, 's'], [6, 'h'], [7, 'h']]), vol: 0.32 },
      ],
    };
  }
  // ---- 1: title (waltz) ----
  {
    const mel = 'A5 . . . C6 . | Bb5 . A5 . G5 . | F5 . . . . . | - . . . C5 . | D5 . F5 . A5 . | G5 . . . F5 . | E5 . G5 . C6 . | F5 . . . . .';
    const chords = ['F', 'Gm', 'F', 'C', 'Dm', 'Bb', 'C', 'F'];
    S[1] = {
      bpm: 92,
      tracks: [
        { inst: 'bell', ...parse(mel), vol: 0.2 },
        { inst: 'pluck', ...chordTrack(chords, 6, 60, [0, null, 1, null, 2, null]), vol: 0.09 },
        { inst: 'pad', ...chordTrack(chords, 6, 48, [0, null, null, null, null, null]), vol: 0.06, padLen: 6 },
        { inst: 'bass', ...bassTrack(chords, 6, 36, [0, null, null, null, null, null]), vol: 0.2 },
      ],
    };
  }
  // ---- 4: cave ----
  {
    const mel = 'A4 . . E5 . . C5 . | B4 . . . G4 . . . | A4 . . E5 . . D5 . | C5 . . . B4 . . . | F4 . . C5 . . A4 . | G4 . . . E4 . . . | A4 . . B4 . . C5 . | E5 . . . . . . .';
    const chords = ['Am', 'Em', 'Am', 'Em', 'F', 'C', 'Dm', 'E'];
    S[4] = {
      bpm: 72,
      tracks: [
        { inst: 'pluck', ...parse(mel), vol: 0.16 },
        { inst: 'pad', ...chordTrack(chords, 8, 45, [0, null, null, null, null, null, null, null]), vol: 0.07, padLen: 8 },
        { inst: 'drip', ...parse('- - - - - - C7 - | - - - - - - - - | - - - G6 - - - - | - - - - - - - - | - - - - - E7 - - | - - - - - - - - | - - C7 - - - - - | - - - - - - - -'), vol: 0.06 },
      ],
    };
  }
  // ---- 6: inside (clinic) ----
  {
    const mel = 'B4 . D5 . G5 . . . | F#5 . E5 . D5 . . . | C5 . E5 . A5 . . . | G5 . F#5 . G5 . . . | B4 . D5 . G5 . B5 . | A5 . G5 . E5 . . . | C5 . D5 . E5 . F#5 . | G5 . . . - . . .';
    const chords = ['G', 'D', 'C', 'G', 'G', 'Em', 'C', 'D'];
    CH['F#'] = [6, 10, 13];
    S[6] = {
      bpm: 96,
      tracks: [
        { inst: 'lead', ...parse(mel), vol: 0.17 },
        { inst: 'pluck', ...chordTrack(chords, 8, 55, [0, null, 1, null, 2, null, 1, null]), vol: 0.1 },
        { inst: 'bass', ...bassTrack(chords, 8, 31, [0, null, null, null, 1, null, null, null]), vol: 0.22 },
      ],
    };
  }
  // ---- 5: finale (march) ----
  {
    const mel = 'D5 . G5 . B5 . . A5 | G5 . D5 . . . B4 . | C5 . E5 . A5 . . G5 | F#5 . . . D5 . . . | D5 . G5 . B5 . D6 . | E6 . D6 . B5 . G5 . | A5 . C6 . B5 . A5 . | G5 . . . - . . .';
    const chords = ['G', 'G', 'C', 'D', 'G', 'Em', 'D', 'G'];
    S[5] = {
      bpm: 124,
      tracks: [
        { inst: 'brass', ...parse(mel), vol: 0.16 },
        { inst: 'pluck', ...chordTrack(chords, 8, 55, [0, 1, 2, 1, 0, 1, 2, 1]), vol: 0.08 },
        { inst: 'bass', ...bassTrack(chords, 8, 31, [0, null, 1, null, 0, null, 1, null]), vol: 0.26 },
        { inst: 'drum', ...drumTrack(8, 8, [[0, 'k'], [2, 's'], [4, 'k'], [5, 'k'], [6, 's'], [1, 'h'], [3, 'h'], [7, 'h']]), vol: 0.3 },
      ],
    };
  }
  // ---- 7: ending ----
  {
    const mel = 'G5 . . . E5 . F5 . | G5 . . . C6 . . . | A5 . . . F5 . G5 . | A5 . . . . . . . | F5 . . . D5 . E5 . | F5 . . . A5 . G5 . | E5 . . . C5 . D5 . | C5 . . . . . . .';
    const chords = ['C', 'C', 'F', 'F', 'Dm', 'G', 'C', 'C'];
    S[7] = {
      bpm: 88,
      tracks: [
        { inst: 'bell', ...parse(mel), vol: 0.2 },
        { inst: 'lead', ...parse(mel), vol: 0.08 },
        { inst: 'pad', ...chordTrack(chords, 8, 48, [0, null, null, null, null, null, null, null]), vol: 0.07, padLen: 8 },
        { inst: 'pluck', ...chordTrack(chords, 8, 60, [0, 1, 2, 3, 2, 1, 0, 1]), vol: 0.07 },
        { inst: 'bass', ...bassTrack(chords, 8, 36, [0, null, null, null, 1, null, null, null]), vol: 0.2 },
      ],
    };
  }
  // ---- 8: boss ----
  {
    CH['A'] = [9, 13, 16];
    const mel = 'D5 . F5 . A5 . G5 F5 | E5 . C5 . D5 . . . | D5 . F5 . A5 . C6 . | Bb5 . A5 . G5 . . . | G5 . Bb5 . D6 . C6 Bb5 | A5 . F5 . G5 . A5 . | F5 . E5 . D5 . C#5 . | D5 . . . - . A4 .';
    const chords = ['Dm', 'C', 'Dm', 'Gm', 'Gm', 'F', 'A', 'Dm'];
    S[8] = {
      bpm: 142,
      tracks: [
        { inst: 'brass', ...parse(mel), vol: 0.15 },
        { inst: 'pluck', ...chordTrack(chords, 8, 57, [0, 1, 2, 1, 0, 1, 2, 1]), vol: 0.07 },
        { inst: 'bass', ...bassTrack(chords, 8, 33, [0, 2, 0, 2, 0, 2, 1, 2]), vol: 0.26 },
        { inst: 'drum', ...drumTrack(8, 8, [[0, 'k'], [3, 'k'], [4, 'k'], [2, 's'], [6, 's'], [1, 'h'], [5, 'h'], [7, 'h']]), vol: 0.34 },
      ],
    };
  }
  return S;
}

// speaker voices: base pitch, waveform
const VOICES = [
  { f: 820, w: 'sine', v: 0.22 }, // huhu
  { f: 150, w: 'triangle', v: 0.32 }, // captain
  { f: 470, w: 'triangle', v: 0.26 }, // doctor
  { f: 210, w: 'square', v: 0.10 }, // chief
  { f: 560, w: 'triangle', v: 0.26 }, // soda
  { f: 360, w: 'triangle', v: 0.26 }, // grandma
  { f: 620, w: 'square', v: 0.09 }, // inventor
  { f: 175, w: 'triangle', v: 0.32 }, // balloon man
  { f: 260, w: 'triangle', v: 0.28 }, // miner
  { f: 230, w: 'triangle', v: 0.28 }, // fisher
  { f: 700, w: 'triangle', v: 0.22 }, // kid1
  { f: 640, w: 'triangle', v: 0.22 }, // kid2
  { f: 680, w: 'sine', v: 0.24 }, // kid3
];

const AUDIO_DIR = new URL('./assets/audio/', import.meta.url);
const MUTE_RAMP = 0.06;

function setGain(param, value, now) {
  param.cancelScheduledValues(now);
  if (value > 0) {
    param.value = value;
    return;
  }
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(0, now + MUTE_RAMP);
}

// Join the tail and head in the decoded buffer so a looping source needs no
// per-loop timer and no silent gap between repetitions.
function smoothLoop(ctx, buffer) {
  const overlap = Math.min(Math.round(buffer.sampleRate * 0.18), Math.floor(buffer.length / 3));
  if (!overlap) return buffer;
  const length = buffer.length - overlap;
  const loop = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const input = buffer.getChannelData(channel);
    const output = loop.getChannelData(channel);
    output.set(input.subarray(0, length));
    for (let i = 0; i < overlap; i++) {
      const mix = i / overlap;
      output[i] = input[length + i] * (1 - mix) + input[i] * mix;
    }
  }
  return loop;
}

export class Sound {
  constructor({ music, effects }) {
    this.ctx = null;
    this.musicOn = music;
    this.effectsOn = effects;
    this.cur = 0;
    this.songGeneration = 0;
    this.timer = null;
    this.sampleBuffers = new Map();
    this.sampleOffsets = new Map();
    this.songBuffers = new Map();
  }
  init(context) {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!context && !AC) return;
    const ctx = (this.ctx = context ?? new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? 1 : 0;
    this.musicBus.connect(this.master);
    this.fx = ctx.createGain();
    this.fx.gain.value = this.effectsOn ? 0.85 : 0;
    this.fx.connect(this.master);
    // shared noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.manifest = fetch(new URL('manifest.json?v=cca8c79', AUDIO_DIR))
      .then((response) => response.ok ? response.json() : null)
      .catch(() => null);
    this.preloadSamples();
    if (this.pending != null) this.music(this.pending);
  }
  setMusic(on) {
    if (this.musicOn === on) return;
    this.musicOn = on;
    if (!this.ctx) return;
    setGain(this.musicBus.gain, on ? 1 : 0, this.ctx.currentTime);
    if (on) this.music(this.pending ?? 0);
    else {
      this.songGeneration++;
      this.cur = 0;
      this.stopTrack(MUTE_RAMP);
    }
  }
  setEffects(on) {
    if (this.effectsOn === on) return;
    this.effectsOn = on;
    if (this.ctx) setGain(this.fx.gain, on ? 0.85 : 0, this.ctx.currentTime);
  }
  async decode(file) {
    if (typeof file !== 'string' || !/^[a-z0-9-]+\.mp3$/.test(file)) return null;
    try {
      const response = await fetch(new URL(file + '?v=cca8c79', AUDIO_DIR));
      if (response.ok) return await this.ctx.decodeAudioData(await response.arrayBuffer());
    } catch { /* the original audio remains available */ }
    return null;
  }
  async preloadSamples() {
    const manifest = await this.manifest;
    const ids = Object.entries(manifest?.sfx ?? {});
    // Small batches leave room on the connection for the map and first song.
    for (let start = 0; start < ids.length; start += 4) {
      await Promise.all(ids.slice(start, start + 4).map(async ([id, files]) => {
        const buffers = await Promise.all([files].flat().map((file) => this.decode(file)));
        const loaded = buffers.filter(Boolean);
        if (loaded.length) this.sampleBuffers.set(Number(id), loaded);
      }));
    }
  }
  loadSong(id) {
    if (!this.songBuffers.has(id)) {
      const load = this.manifest.then(async (manifest) => {
        const buffer = await this.decode(manifest?.music?.[id]);
        return buffer && smoothLoop(this.ctx, buffer);
      }).catch(() => null);
      this.songBuffers.set(id, load);
    }
    return this.songBuffers.get(id);
  }
  // ---------- primitives ----------
  osc(type, f, t0, dur, vol, dest, opt = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t0);
    if (opt.to) o.frequency.exponentialRampToValueAtTime(Math.max(20, opt.to), t0 + (opt.glide || dur));
    if (opt.vib) {
      const l = ctx.createOscillator();
      const lg = ctx.createGain();
      l.frequency.value = 5.5;
      lg.gain.setValueAtTime(0, t0);
      lg.gain.linearRampToValueAtTime(f * opt.vib, t0 + Math.min(0.25, dur));
      l.connect(lg).connect(o.frequency);
      l.start(t0);
      l.stop(t0 + dur + 0.2);
    }
    const a = opt.a ?? 0.008;
    const r = opt.r ?? 0.08;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + a);
    if (opt.decay) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol * (opt.sus ?? 0.001)), t0 + a + opt.decay);
    else g.gain.setValueAtTime(vol, t0 + Math.max(a, dur - r));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + r);
    let node = o;
    if (opt.lp) {
      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.value = opt.lp;
      node.connect(f2);
      node = f2;
    }
    node.connect(g).connect(dest || this.fx);
    o.start(t0);
    o.stop(t0 + dur + r + 0.05);
  }
  noise(t0, dur, vol, type, freq, q, dest, opt = {}) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t0);
    if (opt.to) f.frequency.exponentialRampToValueAtTime(opt.to, t0 + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + (opt.a ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(dest || this.fx);
    s.start(t0, Math.random() * 1.5);
    s.stop(t0 + dur + 0.05);
  }
  inst(name, m, t, dur, vol, dest, padLen) {
    const f = hz(m);
    switch (name) {
      case 'lead':
        this.osc('sine', f, t, dur, vol, dest, { a: 0.02, r: 0.12, vib: 0.012 });
        this.osc('triangle', f * 2, t, dur, vol * 0.18, dest, { a: 0.02, r: 0.1 });
        break;
      case 'pluck':
        this.osc('sine', f, t, 0.5, vol, dest, { a: 0.003, decay: 0.45, r: 0.05 });
        this.osc('sine', f * 4, t, 0.12, vol * 0.25, dest, { a: 0.002, decay: 0.1, r: 0.03 });
        break;
      case 'bass':
        this.osc('triangle', f, t, dur, vol, dest, { a: 0.01, r: 0.06 });
        break;
      case 'bell':
        this.osc('sine', f, t, 1.4, vol, dest, { a: 0.003, decay: 1.3, r: 0.1 });
        this.osc('sine', f * 2.76, t, 0.5, vol * 0.22, dest, { a: 0.002, decay: 0.45, r: 0.05 });
        this.osc('sine', f * 2, t, 0.8, vol * 0.2, dest, { a: 0.002, decay: 0.7, r: 0.05 });
        break;
      case 'pad': {
        const d = (padLen || 4) * dur;
        this.osc('sawtooth', f, t, d, vol, dest, { a: 0.4, r: 0.5, lp: 900 });
        this.osc('sawtooth', f * 1.006, t, d, vol, dest, { a: 0.4, r: 0.5, lp: 900 });
        this.osc('sawtooth', f * 1.5, t, d, vol * 0.6, dest, { a: 0.5, r: 0.5, lp: 800 });
        break;
      }
      case 'brass':
        this.osc('square', f, t, dur, vol, dest, { a: 0.03, r: 0.08, lp: 1800, vib: 0.008 });
        this.osc('sawtooth', f, t, dur, vol * 0.4, dest, { a: 0.03, r: 0.08, lp: 1400 });
        break;
      case 'drip':
        this.osc('sine', f, t, 0.12, vol, dest, { a: 0.002, to: f * 1.6, glide: 0.08, decay: 0.1, r: 0.02 });
        break;
    }
  }
  drum(kind, t, vol, dest) {
    if (kind === 'k') {
      this.osc('sine', 130, t, 0.16, vol, dest, { to: 48, glide: 0.12, a: 0.002, decay: 0.15, r: 0.02 });
    } else if (kind === 's') {
      this.noise(t, 0.12, vol * 0.45, 'bandpass', 1900, 0.9, dest);
    } else {
      this.noise(t, 0.04, vol * 0.3, 'highpass', 7500, 0.7, dest);
    }
  }
  // ---------- music ----------
  music(id) {
    this.pending = id;
    if (!this.ctx || !this.musicOn || this.cur === id) return;
    this.cur = id;
    const generation = ++this.songGeneration;
    this.stopTrack();
    if (!id) return;
    this.playProceduralMusic(id);
    this.loadSong(id).then((buffer) => {
      if (buffer && this.musicOn && generation === this.songGeneration) {
        this.playRecordedMusic(buffer);
      }
    });
  }
  stopTrack(fade = 0.25) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const old = this.mus;
    const source = this.musicSource;
    this.mus = null;
    this.musicSource = null;
    if (old) {
      const now = this.ctx.currentTime;
      old.gain.cancelScheduledValues(now);
      old.gain.setValueAtTime(old.gain.value, now);
      old.gain.linearRampToValueAtTime(0, now + fade);
      if (source) source.stop(now + fade);
      setTimeout(() => old.disconnect(), fade * 1000 + 30);
    }
  }
  newTrack(level = 0.55) {
    this.mus = this.ctx.createGain();
    this.mus.gain.value = level;
    this.mus.connect(this.musicBus);
    return this.mus;
  }
  playRecordedMusic(buffer) {
    this.stopTrack();
    const track = this.newTrack(0);
    track.gain.linearRampToValueAtTime(0.55, this.ctx.currentTime + 0.25);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(track);
    source.start();
    this.musicSource = source;
  }
  playProceduralMusic(id) {
    this.songs ??= buildSongs();
    const song = this.songs[id];
    if (!song) return;
    const spb = 60 / song.bpm / 2; // 8th note
    const total = Math.max(...song.tracks.map((t) => t.steps));
    let step = 0;
    let next = this.ctx.currentTime + 0.12;
    const dest = this.newTrack();
    const tick = () => {
      if (!this.ctx) return;
      while (next < this.ctx.currentTime + 0.25) {
        const s = step % total;
        for (const tr of song.tracks) {
          for (const e of tr.ev) {
            if (e.step !== s % tr.steps && !(tr.steps === total && e.step === s)) continue;
            if (e.step !== s % tr.steps) continue;
            if (tr.inst === 'drum') this.drum(e.drum, next, tr.vol, dest);
            else for (const m of e.notes) this.inst(tr.inst, m, next, e.len * spb * 0.95, tr.vol, dest, tr.padLen);
          }
        }
        step++;
        next += spb;
      }
    };
    tick();
    this.timer = setInterval(tick, 50);
  }
  jingle(kind) {
    if (!this.ctx || !this.effectsOn) return;
    const t = this.ctx.currentTime + 0.02;
    if (kind === 'item') {
      // duck the music
      this.mus?.gain.setTargetAtTime(0.12, t, 0.05);
      this.mus?.gain.setTargetAtTime(0.55, t + 2.6, 0.4);
      const seq = [72, 76, 79, 84, 88];
      seq.forEach((m, i) => this.inst('bell', m, t + i * 0.09, 0.3, 0.22));
      [72, 76, 79, 84].forEach((m) => this.inst('lead', m, t + 0.5, 1.4, 0.1));
      this.inst('bell', 91, t + 0.55, 1.2, 0.16);
      this.noise(t + 0.5, 1.2, 0.05, 'highpass', 6000, 0.5);
    } else if (kind === 'solve') {
      [79, 84, 88, 91, 96].forEach((m, i) => this.inst('bell', m, t + i * 0.07, 0.3, 0.16));
    } else if (kind === 'stamp') {
      this.inst('bell', 88, t, 0.3, 0.16);
      this.inst('bell', 93, t + 0.1, 0.3, 0.16);
    }
  }
  // ---------- sfx ----------
  sfx(id, vol = 1, pitch = 1) {
    if (!this.ctx || !this.effectsOn) return;
    const samples = this.sampleBuffers.get(id);
    if (samples) {
      const index = this.sampleOffsets.get(id) ?? 0;
      this.sampleOffsets.set(id, (index + 1) % samples.length);
      const source = this.ctx.createBufferSource();
      source.buffer = samples[index];
      source.playbackRate.value = Math.max(0.1, pitch);
      const gain = this.ctx.createGain();
      gain.gain.value = vol;
      source.connect(gain).connect(this.fx);
      source.start();
      return;
    }
    const t = this.ctx.currentTime + 0.005;
    const v = vol;
    switch (id) {
      case 0: this.noise(t, 0.05, 0.09 * v, 'lowpass', 1400 * pitch, 0.7); break;
      case 2: this.noise(t, 0.45, 0.18 * v, 'bandpass', 3200 * pitch, 1.2, null, { to: 1400 * pitch, a: 0.03 }); break;
      case 3: this.noise(t, 0.6, 0.25 * v, 'lowpass', 300, 0.8, null, { to: 2600, a: 0.05 }); this.osc('sine', 90, t, 0.4, 0.2 * v, null, { to: 60 }); break;
      case 4: this.noise(t, 0.7, 0.18 * v, 'highpass', 2600 * pitch, 0.6); break;
      case 5: this.osc('sine', 220, t, 0.5, 0.15 * v, null, { to: 700, glide: 0.45 }); this.noise(t, 0.45, 0.05 * v, 'bandpass', 2000, 1); break;
      case 6: this.noise(t, 0.06, 0.25 * v, 'highpass', 2000, 0.5); this.osc('sine', 900 * pitch, t, 0.12, 0.15 * v, null, { to: 200 }); break;
      case 7: this.osc('square', 300, t, 0.14, 0.07 * v, null, { to: 640, lp: 2200 }); break;
      case 8: this.osc('sine', 140, t, 0.14, 0.3 * v * pitch, null, { to: 55 }); this.noise(t, 0.1, 0.1 * v, 'lowpass', 700, 0.7); break;
      case 9: this.osc('square', 520, t, 0.22, 0.09 * v, null, { to: 180, lp: 2000 }); this.noise(t, 0.12, 0.1 * v, 'bandpass', 1200, 1); break;
      case 10: this.osc('sine', 720 * pitch, t, 0.12, 0.16 * v, null, { to: 1500 * pitch, glide: 0.1 }); this.osc('sine', 1440 * pitch, t + 0.06, 0.1, 0.08 * v); break;
      case 11: this.jingle('solve'); break;
      case 12: this.noise(t, 1.6, 0.35 * v, 'lowpass', 220, 0.8, null, { a: 0.1 }); this.osc('sine', 48, t, 1.4, 0.25 * v); break;
      case 13:
        for (let i = 0; i < 26; i++) this.noise(t + Math.random() * 1.0, 0.03, 0.08 * v, 'bandpass', 3000 + Math.random() * 3000, 2);
        this.noise(t, 1.1, 0.06 * v, 'highpass', 5000, 0.5);
        break;
      case 14: this.noise(t, 0.35, 0.28 * v, 'lowpass', 900 * pitch, 0.6); this.osc('sine', 160 * pitch, t, 0.25, 0.18 * v, null, { to: 90 }); break;
      case 15: this.osc('sawtooth', 110, t, 1.0, 0.06 * v, null, { to: 240, glide: 0.8, lp: 1600 }); this.osc('square', 220, t + 0.3, 0.8, 0.03 * v, null, { lp: 1200 }); break;
      case 16: this.noise(t, 0.6, 0.3 * v, 'bandpass', 1100, 0.8, null, { to: 500 }); break;
      case 17: this.jingle('stamp'); break;
      case 18: this.osc('square', 880 * pitch, t, 0.05, 0.05 * v, null, { lp: 3000 }); break;
      case 20:
        for (let i = 0; i < 8; i++) this.osc('square', 70 + (i % 2) * 6, t + i * 0.12, 0.09, 0.06 * v, null, { lp: 500 });
        this.osc('sine', 180, t, 1.2, 0.05 * v, null, { to: 320 });
        break;
      case 21: [76, 79, 83, 88].forEach((m, i) => this.inst('bell', m, t + i * 0.08, 0.3, 0.12 * v)); break;
      case 23: this.noise(t, 0.5, 0.14 * v, 'bandpass', 600, 1.4, null, { to: 3200, a: 0.1 }); break;
      case 24: this.osc('sawtooth', 110, t, 1.5, 0.1 * v, null, { a: 0.1, lp: 700 }); this.osc('sawtooth', 165, t, 1.5, 0.08 * v, null, { a: 0.1, lp: 700 }); break;
      case 25: this.noise(t, 0.7, 0.22 * v, 'bandpass', 4200, 1.2, null, { to: 700 }); break;
      case 26: this.osc('square', 200, t, 0.09, 0.06 * v, null, { lp: 900 }); this.osc('square', 160, t + 0.11, 0.12, 0.06 * v, null, { lp: 900 }); break;
      case 27: this.osc('square', 660, t, 0.06, 0.05 * v, null, { lp: 3000 }); this.osc('square', 990, t + 0.07, 0.08, 0.05 * v, null, { lp: 3000 }); break;
      case 28: this.noise(t, 0.07, 0.22 * v, 'highpass', 4800, 0.8); this.osc('square', 2600 * pitch, t, 0.03, 0.05 * v, null, { to: 1700, lp: 5000 }); break;
      case 29: this.noise(t, 0.38, 0.32 * v, 'lowpass', 500, 0.9, null, { to: 3200, a: 0.01 }); this.osc('sine', 150 * pitch, t, 0.25, 0.25 * v, null, { to: 60 }); break;
      case 30:
        this.noise(t, 1.1, 0.55 * v, 'lowpass', 1400, 0.7, null, { to: 180, a: 0.005 });
        this.osc('sine', 90 * pitch, t, 0.7, 0.45 * v, null, { to: 32 });
        for (let i = 0; i < 10; i++) this.noise(t + 0.08 + Math.random() * 0.6, 0.04, 0.12 * v, 'bandpass', 1500 + Math.random() * 2500, 1.5);
        break;
      case 31: this.noise(t, 0.18, 0.3 * v, 'bandpass', 2400, 1.2); this.osc('square', 320 * pitch, t, 0.14, 0.06 * v, null, { to: 90, lp: 1500 }); break;
      case 32: this.osc('sine', 2300 * pitch, t, 0.35, 0.09 * v, null, { a: 0.002, decay: 0.3 }); this.osc('sine', 3450 * pitch, t, 0.25, 0.05 * v, null, { a: 0.002, decay: 0.2 }); break;
      case 40: this.osc('sine', 600, t, 0.05, 0.06 * v, null, { to: 900 }); break; // ui open
      case 41: this.osc('triangle', 520, t, 0.04, 0.05 * v); break; // ui tick
      case 42: this.noise(t, 0.15, 0.2, 'highpass', 3000, 0.6); this.osc('sine', 1200, t, 0.08, 0.06); break; // shutter
    }
  }
  voice(spk, ch) {
    if (!this.ctx || !this.effectsOn) return;
    const vc = VOICES[spk];
    if (!vc) return;
    const code = ch.charCodeAt(0);
    // Hangul vowel index influences pitch a little (deterministic)
    let k = 0;
    if (code >= 0xac00 && code <= 0xd7a3) k = (((code - 0xac00) / 28) | 0) % 21;
    const f = vc.f * (0.86 + (k % 7) * 0.05) * (0.96 + Math.random() * 0.08);
    const t = this.ctx.currentTime + 0.002;
    this.osc(vc.w, f, t, 0.055, vc.v * 0.5, null, { a: 0.004, r: 0.03, to: f * (0.92 + Math.random() * 0.16), glide: 0.05, lp: vc.w === 'square' ? 2400 : undefined });
  }
}
