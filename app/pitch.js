/* Tonhöhen-Erkennung (YIN-Algorithmus, de Cheveigné & Kawahara 2002).
 * Liefert die Grundfrequenz in Hz oder null, wenn kein stimmhafter Ton erkannt wurde. */
(function (root) {
  'use strict';

  const MIN_HZ = 60;
  const MAX_HZ = 500;
  const THRESHOLD = 0.15;

  function rms(buf) {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / buf.length);
  }

  // Wiederverwendeter Puffer, damit pro Frame nichts neu alloziert wird
  let diff = new Float32Array(0);

  function detectPitch(buf, sampleRate, gate) {
    if (rms(buf) < gate) return null;

    const maxTau = Math.min(Math.floor(sampleRate / MIN_HZ), Math.floor(buf.length / 2));
    const minTau = Math.max(2, Math.floor(sampleRate / MAX_HZ));
    const W = buf.length - maxTau; // Fensterlänge
    if (diff.length < maxTau + 1) diff = new Float32Array(maxTau + 1);

    // 1) Differenzfunktion
    for (let tau = 1; tau <= maxTau; tau++) {
      let sum = 0;
      for (let i = 0; i < W; i++) {
        const d = buf[i] - buf[i + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    // 2) Kumulativ-normalisierte Differenz
    diff[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      running += diff[tau];
      diff[tau] = running > 0 ? (diff[tau] * tau) / running : 1;
    }

    // 3) Erstes Minimum unter dem Schwellwert
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (diff[t] < THRESHOLD) {
        while (t + 1 <= maxTau && diff[t + 1] < diff[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau === -1) return null;

    // 4) Parabolische Interpolation für Sub-Sample-Genauigkeit
    let better = tau;
    if (tau > 1 && tau < maxTau) {
      const a = diff[tau - 1], b = diff[tau], c = diff[tau + 1];
      const denom = a + c - 2 * b;
      if (denom !== 0) better = tau + (a - c) / (2 * denom);
    }

    const hz = sampleRate / better;
    return hz >= MIN_HZ && hz <= MAX_HZ ? hz : null;
  }

  const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'H'];

  function noteName(hz) {
    const midi = Math.round(12 * Math.log2(hz / 440) + 69);
    return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
  }

  const api = { detectPitch, noteName, rms, MIN_HZ, MAX_HZ };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Pitch = api;
})(this);
