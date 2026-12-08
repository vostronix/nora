/* stimmKlar – Kern: Mikrofon, Live-Anzeige, Verlauf, Statistik, Ansichten.
 * Stellt window.SK bereit, an das sich Übungen, Aufnahme und Fortschritt hängen. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const els = {
    hz: $('hz'), note: $('note'), status: $('status'),
    gaugeBand: $('gaugeBand'), gaugeMarker: $('gaugeMarker'),
    canvas: $('graph'),
    startBtn: $('startBtn'), toneBtn: $('toneBtn'), micError: $('micError'),
    target: $('target'), tol: $('tol'), sens: $('sens'),
    targetOut: $('targetOut'), tolOut: $('tolOut'), sensOut: $('sensOut'), rangeText: $('rangeText'),
    statIn: $('statIn'), statAvg: $('statAvg'), statTime: $('statTime'), resetBtn: $('resetBtn'),
    themeToggle: $('themeToggle'),
    trainView: $('trainView'), progressView: $('progressView'), exercisePanel: $('exercisePanel'),
  };

  // Darstellungsbereich (logarithmisch, wie das Ohr Tonhöhe wahrnimmt)
  const VIEW_MIN = 60;
  const VIEW_MAX = 400;
  const HISTORY_SECONDS = 10;
  const SMOOTH_WINDOW = 5;
  const GAP_MS = 150;            // so lange ohne Ton → Lücke im Verlauf
  const MIN_SESSION_SECONDS = 5; // kürzere Einheiten werden nicht gespeichert

  const settings = loadSettings();
  const state = {
    running: false,
    ctx: null, stream: null, analyser: null, buffer: null,
    raf: 0, wakeLock: null,
    recent: [], lastVoiced: 0, current: null,
    history: [],
    stats: emptyStats(),
    session: null,
    lastFrame: 0,
    tone: null,
    view: 'free',
  };
  const listeners = { frame: [], start: [], stop: [], view: [], settings: [] };

  function emptyStats() { return { voiced: 0, inTarget: 0, sum: 0, count: 0 }; }
  function emit(evt, payload) { listeners[evt].slice().forEach((fn) => fn(payload)); }

  /* ---------- Einstellungen ---------- */
  function loadSettings() {
    const defaults = { target: 200, tol: 20, sens: 5 };
    try {
      return Object.assign(defaults, JSON.parse(localStorage.getItem('sk-settings') || '{}'));
    } catch (_) {
      return defaults;
    }
  }
  function saveSettings(silent) {
    localStorage.setItem('sk-settings', JSON.stringify(settings));
    if (!silent) window.dispatchEvent(new CustomEvent('sk-store', { detail: { kind: 'settings', action: 'change' } }));
  }
  // Von außen (Synchronisation) gesetzte Werte übernehmen, ohne erneut eine Änderung zu melden
  function applySettings(values) {
    for (const k of ['target', 'tol', 'sens']) {
      if (Number.isFinite(values[k])) settings[k] = values[k];
    }
    applySettingsToUI();
    saveSettings(true);
  }

  const lo = () => settings.target - settings.tol;
  const hi = () => settings.target + settings.tol;
  const isIn = (hz) => hz >= lo() && hz <= hi();
  const gate = () => 0.04 * Math.pow(0.003 / 0.04, (settings.sens - 1) / 9); // 1 → unempfindlich, 10 → sehr empfindlich

  function applySettingsToUI() {
    els.target.value = settings.target;
    els.tol.value = settings.tol;
    els.sens.value = settings.sens;
    els.targetOut.textContent = settings.target + ' Hz';
    els.tolOut.textContent = '± ' + settings.tol + ' Hz';
    els.sensOut.textContent = settings.sens <= 3 ? 'Niedrig' : settings.sens <= 7 ? 'Mittel' : 'Hoch';
    els.rangeText.textContent = lo() + ' – ' + hi() + ' Hz';

    const l = pos(lo()), h = pos(hi());
    els.gaugeBand.style.left = l * 100 + '%';
    els.gaugeBand.style.width = (h - l) * 100 + '%';

    document.querySelectorAll('.chip[data-target]').forEach((c) => {
      const on = +c.dataset.target === settings.target && +c.dataset.tol === settings.tol;
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    if (state.tone) state.tone.osc.frequency.setTargetAtTime(settings.target, state.tone.ctx.currentTime, 0.02);
    drawGraph();
    emit('settings', settings);
  }

  function onRangeInput(key) {
    return (e) => {
      settings[key] = +e.target.value;
      applySettingsToUI();
      saveSettings();
    };
  }
  els.target.addEventListener('input', onRangeInput('target'));
  els.tol.addEventListener('input', onRangeInput('tol'));
  els.sens.addEventListener('input', onRangeInput('sens'));

  // Voreinstellungen & „Gut zu wissen“ kommen aus data/content.json
  const presetsEl = $('presets');
  presetsEl.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip[data-target]');
    if (!chip) return;
    settings.target = +chip.dataset.target;
    settings.tol = +chip.dataset.tol;
    applySettingsToUI();
    saveSettings();
  });
  Content.then((c) => {
    presetsEl.innerHTML = c.presets.map((p) =>
      `<button class="chip" type="button" data-target="${+p.target}" data-tol="${+p.tolerance}">${Content.format(p.label)}</button>`).join('');
    if (c.info.items.length) {
      $('infoTitle').innerHTML = Content.format(c.info.title || '');
      $('infoList').innerHTML = c.info.items.map((t) => '<li>' + Content.format(t) + '</li>').join('');
      $('infoCard').hidden = false;
    }
    applySettingsToUI();
  }).catch(() => { /* Meldung erscheint im Übungsbereich */ });

  /* ---------- Skala ---------- */
  function pos(hz) {
    const c = Math.min(VIEW_MAX, Math.max(VIEW_MIN, hz));
    return Math.log(c / VIEW_MIN) / Math.log(VIEW_MAX / VIEW_MIN);
  }
  document.querySelectorAll('.gauge-scale span').forEach((s) => {
    s.style.left = pos(+s.textContent) * 100 + '%';
  });

  /* ---------- Theme ---------- */
  let colors = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    colors = {
      grid: v('--grid'), gridText: v('--grid-text'), lineIn: v('--line-in'), lineOut: v('--line-out'),
      band: v('--accent-soft'), target: v('--target-line'), surface: v('--surface'),
      accent: v('--accent'), text: v('--text'), guide: v('--guide'),
    };
  }
  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('sk-theme', next);
    document.querySelector('meta[name="theme-color"]').content = next === 'dark' ? '#2A1622' : '#CE2A8E';
    readColors();
    drawGraph();
    emit('settings', settings); // Diagramme neu zeichnen
  });

  /* ---------- Ansichten (Tabs) ---------- */
  const tabs = Array.from(document.querySelectorAll('.tab'));
  function setView(view) {
    if (view === state.view) return;
    state.view = view;
    tabs.forEach((t) => {
      const on = t.dataset.view === view;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    if (view === 'progress' && state.running) stop(); // Einheit speichern, bevor ausgewertet wird
    els.trainView.hidden = view === 'progress';
    els.progressView.hidden = view !== 'progress';
    els.exercisePanel.hidden = view !== 'exercise';
    emit('view', view);
    if (view !== 'progress') requestAnimationFrame(resizeCanvas);
    history.replaceState(null, '', view === 'free' ? location.pathname + location.search : '#' + HASHES[view]);
  }
  const HASHES = { exercise: 'uebungen', progress: 'fortschritt' };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => setView(t.dataset.view));
    t.addEventListener('keydown', (e) => {
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir) return;
      const next = tabs[(i + dir + tabs.length) % tabs.length];
      next.focus();
      setView(next.dataset.view);
    });
  });

  /* ---------- Mikrofon ---------- */
  function audioContext() {
    if (!state.ctx) state.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (state.ctx.state === 'suspended') state.ctx.resume();
    return state.ctx;
  }

  async function start() {
    if (state.running) return true;
    hideError();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError('Dein Browser erlaubt hier keinen Mikrofonzugriff. Öffne die App über https:// oder http://localhost.');
      return false;
    }
    try {
      const ctx = audioContext();
      state.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const src = ctx.createMediaStreamSource(state.stream);
      state.analyser = ctx.createAnalyser();
      state.analyser.fftSize = 2048;
      src.connect(state.analyser);
      state.buffer = new Float32Array(state.analyser.fftSize);

      state.running = true;
      state.session = Object.assign(emptyStats(), { start: Date.now() });
      state.lastFrame = performance.now();
      setStartButton(true);
      requestWakeLock();
      state.raf = requestAnimationFrame(loop);
      emit('start');
      return true;
    } catch (err) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      showError(denied
        ? 'Der Mikrofonzugriff wurde blockiert. Bitte erlaube ihn in den Browser-Einstellungen und versuche es erneut.'
        : 'Es wurde kein Mikrofon gefunden oder es ist bereits in Benutzung.');
      return false;
    }
  }

  function stop() {
    if (!state.running) return;
    state.running = false;
    cancelAnimationFrame(state.raf);
    emit('stop'); // vor dem Abschalten des Streams, damit die Aufnahme sauber endet
    if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
    state.analyser = null;
    state.current = null;
    state.recent = [];
    saveSession();
    releaseWakeLock();
    setStartButton(false);
    renderReadout(null);
    setStatus('idle', 'Pausiert');
  }

  function saveSession() {
    const s = state.session;
    state.session = null;
    if (!s || s.voiced < MIN_SESSION_SECONDS) return;
    Store.addSession({
      ts: s.start,
      duration: Math.round((Date.now() - s.start) / 1000),
      voiced: Math.round(s.voiced * 10) / 10,
      inTarget: Math.round(s.inTarget * 10) / 10,
      sum: Math.round(s.sum),
      count: s.count,
      target: settings.target,
      tol: settings.tol,
    });
  }
  window.addEventListener('pagehide', () => { if (state.running) saveSession(); });

  function setStartButton(running) {
    els.startBtn.classList.toggle('running', running);
    els.startBtn.querySelector('span').textContent = running ? 'Stopp' : 'Mikrofon starten';
  }

  els.startBtn.addEventListener('click', () => (state.running ? stop() : start()));

  function showError(msg) { els.micError.textContent = msg; els.micError.hidden = false; }
  function hideError() { els.micError.hidden = true; }

  /* Bildschirm wach halten, während geübt wird */
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) state.wakeLock = await navigator.wakeLock.request('screen');
    } catch (_) { /* optional */ }
  }
  function releaseWakeLock() {
    if (state.wakeLock) state.wakeLock.release().catch(() => {});
    state.wakeLock = null;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.running) requestWakeLock();
  });

  /* ---------- Hauptschleife ---------- */
  function loop(now) {
    if (!state.running) return;
    const dt = Math.min(0.1, (now - state.lastFrame) / 1000);
    state.lastFrame = now;

    state.analyser.getFloatTimeDomainData(state.buffer);
    // Während der Zielton läuft, nicht messen (sonst erkennt das Mikro den eigenen Ton)
    const raw = state.tone ? null : Pitch.detectPitch(state.buffer, state.ctx.sampleRate, gate());

    if (raw !== null) {
      state.recent.push(raw);
      if (state.recent.length > SMOOTH_WINDOW) state.recent.shift();
      state.lastVoiced = now;
    } else if (now - state.lastVoiced > GAP_MS) {
      state.recent = [];
    }

    const hz = state.recent.length >= 2 ? median(state.recent) : null;
    state.current = hz;

    state.history.push({ t: now, hz });
    const cutoff = now - HISTORY_SECONDS * 1000;
    while (state.history.length && state.history[0].t < cutoff) state.history.shift();

    if (hz !== null) {
      const inT = isIn(hz);
      for (const s of [state.stats, state.session]) {
        s.voiced += dt;
        if (inT) s.inTarget += dt;
        s.sum += hz;
        s.count++;
      }
    }

    emit('frame', { hz, dt, now, inTarget: hz !== null && isIn(hz) });

    renderReadout(hz);
    renderStats();
    drawGraph(now);
    state.raf = requestAnimationFrame(loop);
  }

  function median(arr) {
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  /* ---------- Anzeige ---------- */
  let lastStatus = '';
  function setStatus(st, text) {
    const key = st + text;
    if (key === lastStatus) return;
    lastStatus = key;
    els.status.dataset.state = st;
    els.status.textContent = text;
  }

  function renderReadout(hz) {
    if (hz === null) {
      els.hz.textContent = '–';
      els.note.textContent = '–';
      els.gaugeMarker.classList.remove('visible');
      if (state.running) setStatus('idle', state.tone ? 'Zielton läuft …' : 'Sprich oder summe …');
      return;
    }
    els.hz.textContent = Math.round(hz);
    els.note.textContent = Pitch.noteName(hz);
    const inTarget = isIn(hz);
    els.gaugeMarker.style.left = pos(hz) * 100 + '%';
    els.gaugeMarker.classList.add('visible');
    els.gaugeMarker.classList.toggle('in', inTarget);
    if (inTarget) setStatus('in', 'Im Zielbereich');
    else if (hz < lo()) setStatus('low', 'Etwas höher ↑');
    else setStatus('high', 'Etwas tiefer ↓');
  }

  function renderStats() {
    const s = state.stats;
    els.statIn.textContent = s.voiced > 0.3 ? Math.round((s.inTarget / s.voiced) * 100) + ' %' : '–';
    els.statAvg.textContent = s.count ? Math.round(s.sum / s.count) + ' Hz' : '–';
    els.statTime.textContent = Math.round(s.voiced) + ' s';
  }

  els.resetBtn.addEventListener('click', () => {
    state.stats = emptyStats();
    state.history = [];
    renderStats();
    drawGraph();
  });

  /* ---------- Canvas-Hilfen ---------- */
  function fitCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    const c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, w: r.width, h: r.height };
  }

  /* ---------- Live-Verlauf ---------- */
  let G = null;
  function resizeCanvas() {
    if (els.trainView.hidden) return;
    G = fitCanvas(els.canvas);
    drawGraph();
  }
  new ResizeObserver(resizeCanvas).observe(els.canvas);

  const PAD_LEFT = 44, PAD_RIGHT = 12, PAD_Y = 12;

  function drawGraph(now) {
    if (!G || !G.w || !G.h) return;
    const { c: g, w: W, h: H } = G;
    now = now || performance.now();
    const yFor = (hz) => PAD_Y + (1 - pos(hz)) * (H - 2 * PAD_Y);
    g.clearRect(0, 0, W, H);

    drawBackdrop(g, W, H, yFor, lo(), hi(), settings.target);

    // Mit Führungslinie liegt „jetzt“ bei 75 %, damit man sieht, was kommt
    const guide = SK.guide;
    const nowFrac = guide ? 0.75 : 1;
    const span = HISTORY_SECONDS * 1000;
    const plotW = W - PAD_LEFT - PAD_RIGHT;
    const xFor = (t) => PAD_LEFT + (nowFrac - (now - t) / span) * plotW;

    if (guide) {
      g.save();
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = colors.guide;
      g.lineWidth = 16;
      g.beginPath();
      let started = false;
      for (let x = PAD_LEFT; x <= W - PAD_RIGHT; x += 4) {
        const t = now - (nowFrac - (x - PAD_LEFT) / plotW) * span;
        const f = guide(t);
        if (f === null) { started = false; continue; }
        if (!started) { g.moveTo(x, yFor(f)); started = true; } else g.lineTo(x, yFor(f));
      }
      g.stroke();
      // „Jetzt“-Markierung
      const xn = xFor(now);
      g.strokeStyle = colors.gridText;
      g.lineWidth = 1;
      g.setLineDash([3, 4]);
      g.beginPath(); g.moveTo(xn, PAD_Y); g.lineTo(xn, H - PAD_Y); g.stroke();
      g.restore();
    }

    drawTrack(g, state.history, xFor, yFor, (hz, t) => (guide ? guideHit(guide, hz, t) : isIn(hz)), true);
  }

  // Treffer, wenn die Stimme höchstens 1,5 Halbtöne von der Führungslinie entfernt ist
  function guideHit(guide, hz, t) {
    const f = guide(t);
    return f !== null && Math.abs(12 * Math.log2(hz / f)) <= 1.5;
  }

  function drawBackdrop(g, W, H, yFor, bandLo, bandHi, target, ticks) {
    const yHi = yFor(bandHi), yLo = yFor(bandLo);
    g.fillStyle = colors.band;
    g.fillRect(PAD_LEFT, yHi, W - PAD_LEFT - PAD_RIGHT, yLo - yHi);

    g.font = '12px "DM Sans", sans-serif';
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.lineWidth = 1;
    for (const f of ticks || [80, 100, 150, 200, 250, 300, 400]) {
      const y = Math.round(yFor(f)) + 0.5;
      g.strokeStyle = colors.grid;
      g.beginPath(); g.moveTo(PAD_LEFT, y); g.lineTo(W - PAD_RIGHT, y); g.stroke();
      g.fillStyle = colors.gridText;
      g.fillText(String(f), PAD_LEFT - 8, Math.min(H - 8, Math.max(8, y)));
    }

    const yT = yFor(target);
    g.strokeStyle = colors.target;
    g.lineWidth = 2;
    g.setLineDash([6, 6]);
    g.beginPath(); g.moveTo(PAD_LEFT, yT); g.lineTo(W - PAD_RIGHT, yT); g.stroke();
    g.setLineDash([]);
  }

  function drawTrack(g, pts, xFor, yFor, hit, withDot) {
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.hz === null || b.hz === null) continue;
      g.strokeStyle = hit(b.hz, b.t) ? colors.lineIn : colors.lineOut;
      g.beginPath();
      g.moveTo(xFor(a.t), yFor(a.hz));
      g.lineTo(xFor(b.t), yFor(b.hz));
      g.stroke();
    }
    const last = pts[pts.length - 1];
    if (withDot && last && last.hz !== null) {
      g.fillStyle = hit(last.hz, last.t) ? colors.lineIn : colors.lineOut;
      g.strokeStyle = colors.surface;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(xFor(last.t), yFor(last.hz), 7, 0, Math.PI * 2);
      g.fill(); g.stroke();
    }
  }

  /* Kurve einer Aufnahme (t in ms ab Aufnahmebeginn) inkl. Abspielposition */
  function drawCurve(canvas, rec, playhead) {
    const { c: g, w: W, h: H } = fitCanvas(canvas);
    if (!W || !H) return;
    const bandLo = rec.target - rec.tol, bandHi = rec.target + rec.tol;
    const yFor = (hz) => 6 + (1 - pos(hz)) * (H - 12);
    const xFor = (t) => PAD_LEFT + (t / rec.duration) * (W - PAD_LEFT - PAD_RIGHT);
    g.clearRect(0, 0, W, H);
    drawBackdrop(g, W, H, yFor, bandLo, bandHi, rec.target, [100, 200, 300]);
    drawTrack(g, rec.track, xFor, yFor, (hz) => hz >= bandLo && hz <= bandHi, false);
    if (playhead != null) {
      const x = xFor(Math.min(rec.duration, playhead));
      g.strokeStyle = colors.text;
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, 2); g.lineTo(x, H - 2); g.stroke();
    }
  }

  /* ---------- Zielton ---------- */
  function playTone() {
    if (state.tone) { stopTone(); return; }
    const ctx = audioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = settings.target;
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.18, ctx.currentTime + 1.6);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 2);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 2.05);
    state.tone = { ctx, osc, gain };
    $('toneBtn').classList.add('playing');
    osc.onended = () => {
      if (state.tone && state.tone.osc === osc) {
        state.tone = null;
        $('toneBtn').classList.remove('playing');
      }
    };
  }
  function stopTone() {
    const t = state.tone;
    if (!t) return;
    t.gain.gain.cancelScheduledValues(t.ctx.currentTime);
    t.gain.gain.setTargetAtTime(0, t.ctx.currentTime, 0.02);
    t.osc.stop(t.ctx.currentTime + 0.1);
  }
  els.toneBtn.addEventListener('click', playTone);

  /* ---------- Öffentliche Schnittstelle ---------- */
  const SK = window.SK = {
    settings, lo, hi, isIn, pos,
    get running() { return state.running; },
    get stream() { return state.stream; },
    get view() { return state.view; },
    get colors() { return colors; },
    start, stop, setView, drawCurve, fitCanvas, guideHit, applySettings,
    guide: null, // function(t) → Hz | null; Führungslinie im Live-Verlauf
    on(evt, fn) {
      listeners[evt].push(fn);
      return () => { const i = listeners[evt].indexOf(fn); if (i >= 0) listeners[evt].splice(i, 1); };
    },
  };

  /* ---------- Init ---------- */
  readColors();
  applySettingsToUI();
  renderStats();
  // Direktlinks: #uebungen, #fortschritt (nach dem Laden aller Module)
  window.addEventListener('DOMContentLoaded', () => {
    const v = Object.keys(HASHES).find((k) => '#' + HASHES[k] === location.hash);
    if (v) setView(v);
  });
  if (document.fonts) document.fonts.ready.then(() => drawGraph());
})();
