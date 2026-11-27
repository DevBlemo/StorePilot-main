// Afrobeats-inspired groove in A minor / C major, 108 BPM. Effects use the same scale and reverb.
const fs = require('fs');
const SR = 44100, DUR = 20, N = SR * DUR, BEAT = 60 / 108, B = n => n * BEAT, S16 = BEAT / 4;
const buf = () => [new Float32Array(N), new Float32Array(N)];
const music = buf(), keysBus = buf(), sfx = buf(), send = buf();
let seed = 1234; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 * 2 - 1;
const midi = m => 440 * Math.pow(2, (m - 69) / 12);

function add(bus, t, dur, fn, gain = 1, pan = 0, wet = 0) {
  const i0 = Math.round(t * SR), n = Math.min(Math.round(dur * SR), N - i0);
  const l = Math.cos((pan + 1) * Math.PI / 4), r = Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < n; i++) {
    if (i0 + i < 0) continue;
    const dt = i / SR, v = fn(dt) * gain;
    bus[0][i0 + i] += v * l; bus[1][i0 + i] += v * r;
    if (wet) { send[0][i0 + i] += v * l * wet; send[1][i0 + i] += v * r * wet; }
  }
}
const TAU = Math.PI * 2;
const keyNote = (f, dur) => dt => {           // soft FM electric piano
  const a = Math.min(1, dt / .006), rel = Math.min(1, (dur - dt) / .05);
  const env = a * rel * Math.exp(-dt * 2.4);
  return env * (Math.sin(TAU * f * dt + 1.3 * Math.exp(-dt * 7) * Math.sin(TAU * f * dt)) + .1 * Math.sin(TAU * 3 * f * dt) * Math.exp(-dt * 9));
};
const padNote = (f, dur) => dt => {
  const env = Math.min(1, dt / .35) * Math.min(1, (dur - dt) / .4);
  return env * (Math.sin(TAU * f * dt) + .35 * Math.sin(TAU * f * 1.003 * dt) + .15 * Math.sin(TAU * 2 * f * dt));
};
const marimba = f => dt => Math.min(1, dt / .002) * (Math.sin(TAU * f * dt) * Math.exp(-dt * 9) + .22 * Math.sin(TAU * f * 3.93 * dt) * Math.exp(-dt * 34));
const logDrum = f => dt => {
  const g = f * (1 + .55 * Math.exp(-dt * 30));
  return Math.tanh(1.7 * Math.sin(TAU * g * dt) * Math.exp(-dt * 5.2)) * Math.min(1, dt / .003);
};
let kp = 0;
const kick = () => { let ph = 0; return dt => { ph += TAU * (46 + 70 * Math.exp(-dt * 38)) / SR; return Math.sin(ph) * Math.exp(-dt * 10) * Math.min(1, dt / .002); }; };
const noiseHit = (dec, hp = .92) => { let prev = 0; return dt => { const x = rnd(), y = x - hp * prev; prev = x; return y * Math.exp(-dt * dec); }; };

// Harmony by beat (MIDI): A minor to F to C to G, then a lift into C major at the outro.
const CHORDS = [
  [0, [57, 60, 64, 67, 71], 45], [5, [57, 60, 64, 67, 71], 45], [9, [53, 57, 60, 64, 67], 41],
  [13, [55, 60, 64, 67, 71], 48], [17, [55, 59, 62, 64, 67], 43], [21, [53, 57, 60, 64, 69], 41],
  [23, [55, 59, 62, 67, 69], 43], [25, [53, 57, 60, 64, 67], 41], [27, [55, 59, 62, 65, 69], 43], [29, [55, 60, 64, 67, 71, 74], 48],
];
const chordAt = bt => { let c = CHORDS[0]; for (const x of CHORDS) if (bt >= x[0]) c = x; return c; };

// Pads
CHORDS.forEach((c, i) => {
  const end = i + 1 < CHORDS.length ? CHORDS[i + 1][0] : 36;
  c[1].forEach((m, j) => add(music, B(c[0]), B(end - c[0]) + .25, padNote(midi(m), B(end - c[0]) + .25), .028, (j - 2) * .22, .3));
});

// Groove on 16ths. Bars start at beat 1, so beat 5 lands on a downbeat with the visual reveal.
const KICK = [0, 6, 8, 14], RIM = [4, 7, 12, 15], BELL = [0, 3, 6, 10, 12], LOG = [0, 3, 6, 10, 13], STAB = [2, 5, 10, 13];
const STOP = 33;
for (let step = 0; step < 36 * 4; step++) {
  const bt = step / 4, t = bt * BEAT;
  const s = ((step - 4) % 16 + 16) % 16;
  const [, notes, root] = chordAt(bt);
  const full = bt >= 5;
  if (bt < STOP) {
    add(music, t, .12, noiseHit(step % 2 ? 60 : 38, .95), step % 4 === 2 ? .040 : .022, step % 2 ? .25 : -.25);
    if (KICK.includes(s)) add(music, t, .4, kick(), .62);
  }
  if (full && bt < STOP) {
    if (RIM.includes(s)) add(music, t, .09, noiseHit(70, .7), .085, -.12, .35);
    if (BELL.includes(s)) add(keysBus, t, .22, marimba(midi(76)), .032, .35, .4);
    if (LOG.includes(s)) {
      const off = s === 6 ? 7 : s === 13 ? 12 : 0;
      add(keysBus, t, .5, logDrum(midi(root - 12 + off)), .24);
    }
    if (STAB.includes(s)) notes.slice(0, 4).forEach((m, j) => add(keysBus, t, .34, keyNote(midi(m + 12), .34), .03, (j - 1.5) * .25, .5));
  }
}
// Sidechain-style duck on the pad-side music
// Outro: chord rings, a long bass note, a last melodic rise
add(keysBus, B(29), B(7), logDrum(midi(36)), .3);
[48, 55, 60, 64, 67, 71, 74].forEach((m, j) => add(keysBus, B(29) + j * .025, B(7), keyNote(midi(m + 12), B(7)), .05, (j - 3) * .18, .7));

// Effects in key
const TAP = { 6: 76, 7: 79, 8: 81, 9: 84, 12: 79, 14: 81, 15: 84, 16: 88, 19: 76 };
for (const [bt, m] of Object.entries(TAP)) add(sfx, B(+bt), .5, marimba(midi(m)), .085, .1, .4);
[84, 88, 91, 96].forEach((m, j) => add(sfx, B(17) + j * S16, .9, marimba(midi(m)), .1, -.2 + j * .13, .6));
[[21, 76], [22, 79], [22.5, 81], [23, 84]].forEach(([bt, m]) => add(sfx, B(bt), .7, marimba(midi(m)), .09, .15, .6));
add(sfx, B(23), .9, marimba(midi(88)), .08, -.15, .6);
// The network drop: a tone falling an octave and a bit from A5 to A3.
{ let ph = 0; add(sfx, B(1), .7, dt => { const f = 880 * Math.pow(.25, Math.min(1, dt / .55)); ph += TAU * f / SR; return Math.sin(ph) * Math.min(1, dt / .01) * Math.exp(-dt * 4.6); }, .13, 0, .6); }
// Whooshes for the wipes
const whoosh = (t, d, g) => { let lp = 0; add(sfx, t - d * .5, d, dt => { const k = dt / d, cut = .02 + .22 * Math.sin(Math.PI * k); lp += cut * (rnd() - lp); return lp * Math.sin(Math.PI * k) ** 2; }, g, 0, .4); };
whoosh(B(5), .85, .28); whoosh(B(25), .6, .17); whoosh(B(29), .6, .17);
// Riser back into the groove
{ let lp = 0; add(sfx, B(3), B(2), dt => { const k = dt / B(2); lp += (.015 + .2 * k * k) * (rnd() - lp); return lp * k * k; }, .24, 0, .3); }

// Kick-keyed duck for bass and keys
const duck = new Float32Array(N).fill(1);
for (let step = 0; step < 36 * 4; step++) {
  const s = ((step - 4) % 16 + 16) % 16; const bt = step / 4;
  if (!KICK.includes(s) || bt >= STOP) continue;
  const i0 = Math.round(bt * BEAT * SR), n = Math.round(.16 * SR);
  for (let i = 0; i < n && i0 + i < N; i++) duck[i0 + i] = Math.min(duck[i0 + i], 1 - .35 * (1 - i / n));
}
for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) music[c][i] += keysBus[c][i] * duck[i];

// The muffle: music closes down on the drop and opens on the reveal.
const cutoff = t => t < B(1) ? 5200 : t < B(1) + .12 ? 5200 + (420 - 5200) * (t - B(1)) / .12 : t < B(5) - .3 ? 420 : t < B(5) ? 420 + (14000 - 420) * Math.pow((t - (B(5) - .3)) / .3, 3) : 14000;
for (let c = 0; c < 2; c++) {
  let a = 0, b = 0;
  for (let i = 0; i < N; i++) {
    const g = 1 - Math.exp(-TAU * cutoff(i / SR) / SR);
    a += g * (music[c][i] - a); b += g * (a - b);
    music[c][i] = i / SR < B(5) ? b * (i / SR < B(1) ? .9 : .62) : b;
  }
}

// One shared room: Schroeder reverb
function reverb(x, spread) {
  const out = new Float32Array(N);
  [1557, 1617, 1491, 1422].forEach(d0 => {
    const d = d0 + spread, line = new Float32Array(d); let p = 0, lp = 0;
    for (let i = 0; i < N; i++) { const y = line[p]; lp += .4 * (y - lp); line[p] = x[i] + lp * .8; p = (p + 1) % d; out[i] += y * .25; }
  });
  [225, 556].forEach(d0 => {
    const d = d0 + spread, line = new Float32Array(d); let p = 0;
    for (let i = 0; i < N; i++) { const y = line[p], v = out[i]; line[p] = v + y * .5; out[i] = y - v * .5; p = (p + 1) % d; }
  });
  return out;
}
const rv = [reverb(send[0], 0), reverb(send[1], 23)];

// Mix, gentle saturation, and tail fade so the last frame lands clean
const data = Buffer.alloc(44 + N * 4);
data.write('RIFF', 0); data.writeUInt32LE(36 + N * 4, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22);
data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  const t = i / SR, fade = Math.min(1, (DUR - t) / 1.1), fadeIn = Math.min(1, t / .01);
  for (let c = 0; c < 2; c++) {
    const v = Math.tanh((music[c][i] + sfx[c][i] + rv[c][i] * .55) * 1.05) * fade * fadeIn;
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + (i * 2 + c) * 2);
  }
}
fs.writeFileSync(__dirname + '/music.wav', data);
console.log('music.wav written');
