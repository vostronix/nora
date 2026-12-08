/* Aufnehmen & Anhören: Audio + Tonhöhenkurve, gespeichert in IndexedDB */
(function () {
  'use strict';

  const MAX_MS = 2 * 60 * 1000;
  const recBtn = document.getElementById('recBtn');
  const recLabel = recBtn.querySelector('span');
  const lastCard = document.getElementById('lastRecording');
  const lastSlot = document.getElementById('lastRecordingSlot');

  let rec = null;

  if (!window.MediaRecorder) {
    recBtn.disabled = true;
    recBtn.title = 'Dein Browser unterstützt keine Aufnahmen.';
  }

  function pickMime() {
    const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
    return types.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  }

  recBtn.addEventListener('click', async () => {
    if (rec) { stopRec(); return; }
    if (!(await SK.start())) return;
    begin();
  });

  function begin() {
    const mime = pickMime();
    let mr;
    try {
      mr = new MediaRecorder(SK.stream, mime ? { mimeType: mime } : undefined);
    } catch (_) {
      return;
    }
    const chunks = [];
    const t0 = performance.now();
    const track = [];
    let lastPush = -Infinity;
    const stats = { voiced: 0, inTarget: 0, sum: 0, count: 0 };

    const off = SK.on('frame', ({ hz, dt, now, inTarget }) => {
      const t = now - t0;
      if (t - lastPush >= 50) { // ~20 Punkte/s reichen für die Kurve
        track.push({ t: Math.round(t), hz: hz === null ? null : Math.round(hz * 10) / 10 });
        lastPush = t;
      }
      if (hz !== null) {
        stats.voiced += dt;
        if (inTarget) stats.inTarget += dt;
        stats.sum += hz;
        stats.count++;
      }
      const sec = Math.floor(t / 1000);
      recLabel.textContent = 'Stopp ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      if (t >= MAX_MS) stopRec();
    });

    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = async () => {
      off();
      rec = null;
      recBtn.classList.remove('recording');
      recLabel.textContent = 'Aufnehmen';
      const duration = Math.round(performance.now() - t0);
      if (duration < 1000 || !chunks.length) return;
      const entry = {
        ts: Date.now(),
        duration,
        mime: mr.mimeType || mime,
        blob: new Blob(chunks, { type: mr.mimeType || mime }),
        track,
        avg: stats.count ? Math.round(stats.sum / stats.count) : null,
        inPct: stats.voiced > 0.3 ? Math.round((stats.inTarget / stats.voiced) * 100) : null,
        target: SK.settings.target,
        tol: SK.settings.tol,
      };
      try {
        entry.id = await Store.addRecording(entry);
      } catch (_) { /* Speichern fehlgeschlagen – trotzdem anzeigen */ }
      const player = createPlayer(entry, { onDelete: () => { lastCard.hidden = true; } });
      lastSlot.replaceChildren(player);
      lastCard.hidden = false;
      player.redraw();
    };

    mr.start(1000);
    rec = { mr };
    recBtn.classList.add('recording');
    recLabel.textContent = 'Stopp 0:00';
  }

  function stopRec() {
    if (rec && rec.mr.state !== 'inactive') rec.mr.stop();
  }
  SK.on('stop', stopRec);

  /* ---------- Player ---------- */
  let playing = null; // nur eine Aufnahme gleichzeitig

  function fmtTime(ms) {
    const s = Math.round(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function fmtDate(ts) {
    return new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function createPlayer(entry, opts) {
    opts = opts || {};
    const el = document.createElement('div');
    el.className = 'player';
    el.innerHTML = `
      <button class="play-btn" type="button" aria-label="Aufnahme abspielen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M8 5v14l11-7z"/><path class="i-pause" d="M7 5h4v14H7zm6 0h4v14h-4z"/></svg>
      </button>
      <div class="player-body">
        <div class="player-meta">
          <strong>${fmtDate(entry.ts)}</strong>
          <span>${fmtTime(entry.duration)}</span>
          <span>Ø ${entry.avg ?? '–'} Hz</span>
          <span>${entry.inPct ?? '–'} % im Ziel</span>
          ${opts.badge ? `<span class="badge">${opts.badge}</span>` : ''}
        </div>
        <canvas class="player-curve" role="img" aria-label="Tonhöhenkurve der Aufnahme. Ziel ${entry.target} Hz."></canvas>
      </div>
      <button class="del-btn" type="button" aria-label="Aufnahme löschen" title="Löschen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Z"/></svg>
      </button>`;

    const canvas = el.querySelector('canvas');
    const playBtn = el.querySelector('.play-btn');
    let audio = null, url = null, raf = 0;

    const draw = () => SK.drawCurve(canvas, entry, audio && !audio.paused ? audio.currentTime * 1000 : null);
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    // Theme-Wechsel → neu zeichnen; Listener räumt sich selbst auf, sobald der Player aus dem DOM ist
    const offSettings = SK.on('settings', () => {
      if (!el.isConnected) { offSettings(); ro.disconnect(); if (audio) audio.pause(); return; }
      draw();
    });

    function tick() {
      draw();
      if (audio && !audio.paused) raf = requestAnimationFrame(tick);
    }
    function setPlaying(on) {
      el.classList.toggle('is-playing', on);
      playBtn.setAttribute('aria-label', on ? 'Pause' : 'Aufnahme abspielen');
    }

    playBtn.addEventListener('click', () => {
      if (!audio) {
        url = URL.createObjectURL(entry.blob);
        audio = new Audio(url);
        audio.addEventListener('ended', () => { setPlaying(false); cancelAnimationFrame(raf); draw(); });
        audio.addEventListener('pause', () => { setPlaying(false); cancelAnimationFrame(raf); });
        audio.addEventListener('play', () => { setPlaying(true); tick(); });
      }
      if (audio.paused) {
        if (playing && playing !== audio) playing.pause();
        playing = audio;
        audio.play().catch(() => {});
      } else {
        audio.pause();
      }
    });

    // Tippen auf die Kurve springt an diese Stelle
    canvas.addEventListener('click', (e) => {
      if (!audio || !isFinite(audio.duration)) return;
      const r = canvas.getBoundingClientRect();
      const plotX = (e.clientX - r.left - 44) / (r.width - 56);
      try { audio.currentTime = Math.max(0, Math.min(1, plotX)) * entry.duration / 1000; } catch (_) {}
      draw();
    });

    el.querySelector('.del-btn').addEventListener('click', async () => {
      if (!confirm('Diese Aufnahme löschen?')) return;
      if (audio) audio.pause();
      if (url) URL.revokeObjectURL(url);
      ro.disconnect();
      if (entry.id != null) await Store.deleteRecording(entry.id).catch(() => {});
      el.remove();
      if (opts.onDelete) opts.onDelete();
    });

    el.redraw = draw; // nach dem Einfügen ins DOM aufrufen, damit sofort gezeichnet wird
    return el;
  }

  window.Recorder = { createPlayer };
})();
