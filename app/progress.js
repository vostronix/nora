/* Fortschritt: Tagesziel, Serie, Verlauf über 14 Tage, Aufnahmen, letzte Übungen */
(function () {
  'use strict';

  const DAYS = 14;
  const root = document.getElementById('progressView');
  const $ = (sel) => root.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

  /* ---------- Daten ---------- */
  function aggregate() {
    const sessions = Store.sessions();
    const byDay = new Map();
    for (const s of sessions) {
      const k = Store.dayKey(s.ts);
      const d = byDay.get(k) || { duration: 0, voiced: 0, inTarget: 0, sum: 0, count: 0 };
      d.duration += s.duration;
      d.voiced += s.voiced;
      d.inTarget += s.inTarget;
      d.sum += s.sum;
      d.count += s.count;
      byDay.set(k, d);
    }

    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const days = [];
    for (let i = DAYS - 1; i >= 0; i--) {
      const date = new Date(today);
      date.setDate(today.getDate() - i);
      const d = byDay.get(Store.dayKey(date)) || null;
      days.push({
        date,
        isToday: i === 0,
        minutes: d ? d.duration / 60 : 0,
        inPct: d && d.voiced > 1 ? Math.round((d.inTarget / d.voiced) * 100) : null,
        avgHz: d && d.count ? Math.round(d.sum / d.count) : null,
      });
    }

    // Serie: aufeinanderfolgende Übungstage bis heute (heute darf noch fehlen)
    let streak = 0;
    const cursor = new Date(today);
    if (!byDay.has(Store.dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    while (byDay.has(Store.dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }

    const totalMin = sessions.reduce((a, s) => a + s.duration, 0) / 60;
    const week = days.slice(-7).reduce((a, d, i) => {
      const s = byDay.get(Store.dayKey(d.date));
      if (s) { a.voiced += s.voiced; a.inTarget += s.inTarget; }
      return a;
    }, { voiced: 0, inTarget: 0 });

    return {
      days, streak, totalMin,
      todayMin: days[days.length - 1].minutes,
      weekPct: week.voiced > 1 ? Math.round((week.inTarget / week.voiced) * 100) : null,
    };
  }

  /* ---------- Rendering ---------- */
  root.innerHTML = `
    <div class="progress-grid">
      <section class="card span-all" aria-labelledby="pgToday">
        <div class="card-head">
          <h2 id="pgToday">Dein Fortschritt</h2>
          <label class="goal-select">Tagesziel
            <select id="goalSel">
              ${[5, 10, 15, 20, 30].map((m) => `<option value="${m}">${m} Min.</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="tiles">
          <div class="tile tile-goal">
            <span class="tile-label">Heute</span>
            <span class="tile-value" id="tToday">0</span>
            <div class="bar" aria-hidden="true"><span id="tTodayBar"></span></div>
          </div>
          <div class="tile"><span class="tile-label">Serie</span><span class="tile-value" id="tStreak">0</span></div>
          <div class="tile"><span class="tile-label">Im Ziel (7 Tage)</span><span class="tile-value" id="tWeek">–</span></div>
          <div class="tile"><span class="tile-label">Gesamt geübt</span><span class="tile-value" id="tTotal">0</span></div>
        </div>
      </section>

      <section class="card chart-card" aria-labelledby="c1t">
        <h3 id="c1t">Übungszeit pro Tag <span class="unit">Minuten · gestrichelt = Tagesziel</span></h3>
        <div class="chart"><canvas id="chMin" role="img" aria-describedby="pgTable"></canvas><div class="tooltip" hidden></div></div>
      </section>
      <section class="card chart-card" aria-labelledby="c2t">
        <h3 id="c2t">Im Zielbereich pro Tag <span class="unit">%</span></h3>
        <div class="chart"><canvas id="chPct" role="img" aria-describedby="pgTable"></canvas><div class="tooltip" hidden></div></div>
      </section>
      <section class="card chart-card span-all" aria-labelledby="c3t">
        <h3 id="c3t">Durchschnittliche Tonhöhe pro Tag <span class="unit">Hz · Fläche = Zielbereich</span></h3>
        <div class="chart"><canvas id="chHz" role="img" aria-describedby="pgTable"></canvas><div class="tooltip" hidden></div></div>
        <details class="table-toggle">
          <summary>Als Tabelle anzeigen</summary>
          <div class="table-wrap"><table id="pgTable"><thead><tr><th>Tag</th><th>Minuten</th><th>Im Ziel</th><th>Ø Hz</th></tr></thead><tbody></tbody></table></div>
        </details>
      </section>

      <section class="card" aria-labelledby="pgRec">
        <h2 id="pgRec">Aufnahmen</h2>
        <p class="muted">Vergleiche deine erste mit deiner neuesten Aufnahme – so hörst du, was sich verändert hat.</p>
        <div id="recList" class="rec-list"></div>
      </section>

      <section class="card" aria-labelledby="pgEx">
        <h2 id="pgEx">Letzte Übungen</h2>
        <ul id="exList" class="result-list"></ul>
      </section>

      <div class="span-all danger-zone">
        <button class="link-btn" type="button" id="clearAll">Alle Fortschrittsdaten und Aufnahmen löschen</button>
      </div>
    </div>`;

  const goalSel = $('#goalSel');
  goalSel.addEventListener('change', () => { Store.setGoal(+goalSel.value); render(); });

  $('#clearAll').addEventListener('click', async () => {
    const remote = window.Sync && Sync.active ? ' Auch die Kopie in deinem verbundenen Konto wird gelöscht.' : '';
    if (!confirm('Wirklich alle Übungsdaten und Aufnahmen löschen?' + remote + ' Das kann nicht rückgängig gemacht werden.')) return;
    await Store.clearAll().catch(() => {});
    render();
  });

  const fmtMin = (m) => (m < 1 && m > 0 ? '< 1' : String(Math.round(m)));
  const fmtDay = (d) => d.date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });

  let data = null;

  function render() {
    data = aggregate();
    const goal = Store.goal();
    goalSel.value = String(goal);

    $('#tToday').innerHTML = `${fmtMin(data.todayMin)}<small> / ${goal} Min.</small>`;
    $('#tTodayBar').style.width = Math.min(100, (data.todayMin / goal) * 100) + '%';
    $('.tile-goal').classList.toggle('reached', data.todayMin >= goal);
    $('#tStreak').innerHTML = `${data.streak}<small> ${data.streak === 1 ? 'Tag' : 'Tage'}</small>`;
    $('#tWeek').textContent = data.weekPct === null ? '–' : data.weekPct + ' %';
    $('#tTotal').innerHTML = `${fmtMin(data.totalMin)}<small> Min.</small>`;

    $('#pgTable tbody').innerHTML = data.days.slice().reverse().map((d) => `
      <tr><td>${fmtDay(d)}</td><td>${d.minutes ? fmtMin(d.minutes) : '–'}</td>
      <td>${d.inPct === null ? '–' : d.inPct + ' %'}</td><td>${d.avgHz ?? '–'}</td></tr>`).join('');

    drawCharts();
    renderExercises();
    renderRecordings();
  }

  function renderExercises() {
    const list = Store.exercises().slice(-8).reverse();
    $('#exList').innerHTML = list.length ? list.map((e) => `
      <li><span>${esc(e.name)} <span class="muted">· ${new Date(e.ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span></span>
      <strong>${e.score === null ? '–' : e.score + ' %'}</strong></li>`).join('')
      : '<li class="empty">Noch keine Übungen – starte eine unter „Übungen“.</li>';
  }

  async function renderRecordings() {
    const box = $('#recList');
    let recs = [];
    try { recs = await Store.recordings(); } catch (_) { /* IndexedDB nicht verfügbar */ }
    box.replaceChildren();
    if (!recs.length) {
      box.innerHTML = '<p class="empty">Noch keine Aufnahmen. Tippe beim Üben auf „Aufnehmen“.</p>';
      return;
    }
    const first = recs[0];
    const ordered = recs.slice().reverse(); // neueste zuerst
    ordered.forEach((r, i) => {
      const badge = r === first && recs.length > 1 ? 'Erste Aufnahme' : i === 0 ? 'Neueste' : '';
      const player = Recorder.createPlayer(r, { badge, onDelete: render });
      box.appendChild(player);
      player.redraw();
    });
  }

  /* ---------- Diagramme ---------- */
  const charts = [
    {
      canvas: $('#chMin'),
      type: 'bar',
      value: (d) => d.minutes || null,
      scale: () => {
        const m = Math.max(Store.goal(), ...data.days.map((d) => d.minutes));
        const step = m > 40 ? 20 : m > 20 ? 10 : 5;
        const max = Math.ceil(m / step) * step;
        return { min: 0, max, ticks: range(0, max, step) };
      },
      ref: () => ({ value: Store.goal(), label: 'Ziel' }),
      tip: (d) => (d.minutes ? fmtMin(d.minutes) + ' Min. geübt' : 'Keine Übung'),
    },
    {
      canvas: $('#chPct'),
      type: 'bar',
      value: (d) => d.inPct,
      scale: () => ({ min: 0, max: 100, ticks: [0, 50, 100] }),
      tip: (d) => (d.inPct === null ? 'Keine Übung' : d.inPct + ' % im Zielbereich'),
    },
    {
      canvas: $('#chHz'),
      type: 'line',
      value: (d) => d.avgHz,
      scale: () => {
        const vals = data.days.map((d) => d.avgHz).filter((v) => v !== null).concat([SK.lo(), SK.hi()]);
        const min = Math.max(0, Math.floor((Math.min(...vals) - 15) / 25) * 25);
        const max = Math.ceil((Math.max(...vals) + 15) / 25) * 25;
        const step = max - min > 150 ? 50 : 25;
        return { min, max, ticks: range(min, max, step) };
      },
      band: () => ({ lo: SK.lo(), hi: SK.hi() }),
      tip: (d) => (d.avgHz === null ? 'Keine Übung' : 'Ø ' + d.avgHz + ' Hz'),
    },
  ];

  function range(a, b, step) { const r = []; for (let v = a; v <= b + 1e-9; v += step) r.push(v); return r; }

  const PAD = { l: 40, r: 10, t: 12, b: 28 };

  function drawCharts() { if (!root.hidden && data) charts.forEach((ch) => drawChart(ch)); }

  function drawChart(ch) {
    const { c: g, w: W, h: H } = SK.fitCanvas(ch.canvas);
    if (!W || !H) return;
    const col = SK.colors;
    const sc = ch.scale();
    const plotW = W - PAD.l - PAD.r, plotH = H - PAD.t - PAD.b;
    const n = data.days.length, slot = plotW / n;
    const y = (v) => PAD.t + (1 - (v - sc.min) / (sc.max - sc.min)) * plotH;
    const xc = (i) => PAD.l + slot * (i + 0.5);
    ch.geo = { slot, xc, y };
    g.clearRect(0, 0, W, H);

    // Hover-Hintergrund
    if (ch.hover != null) {
      g.fillStyle = col.band;
      g.fillRect(PAD.l + slot * ch.hover + 1, PAD.t, slot - 2, plotH);
    }

    // Zielband (Tonhöhe)
    if (ch.band) {
      const b = ch.band();
      g.fillStyle = col.band;
      g.fillRect(PAD.l, y(b.hi), plotW, y(b.lo) - y(b.hi));
    }

    // Gitter + Achse
    g.font = '12px "DM Sans", sans-serif';
    g.textBaseline = 'middle';
    g.textAlign = 'right';
    g.lineWidth = 1;
    for (const v of sc.ticks) {
      const yy = Math.round(y(v)) + 0.5;
      g.strokeStyle = col.grid;
      g.beginPath(); g.moveTo(PAD.l, yy); g.lineTo(W - PAD.r, yy); g.stroke();
      g.fillStyle = col.gridText;
      g.fillText(String(v), PAD.l - 8, yy);
    }

    // Tageslabels
    g.textAlign = 'center';
    g.textBaseline = 'top';
    const every = slot < 24 ? 3 : slot < 48 ? 2 : 1;
    data.days.forEach((d, i) => {
      if ((n - 1 - i) % every) return; // heute immer beschriften
      g.fillStyle = d.isToday ? col.text : col.gridText;
      g.font = (d.isToday ? '700 ' : '') + '12px "DM Sans", sans-serif';
      g.fillText(d.isToday ? 'Heute' : WEEKDAYS[d.date.getDay()] + ' ' + d.date.getDate() + '.', xc(i), H - PAD.b + 8);
    });

    // Daten
    const vals = data.days.map(ch.value);
    if (ch.type === 'bar') {
      const bw = Math.min(28, Math.max(6, slot - 6));
      g.fillStyle = col.accent;
      vals.forEach((v, i) => {
        if (v === null || v <= 0) return;
        const top = y(v), h = Math.max(2, y(sc.min) - top);
        g.beginPath();
        if (g.roundRect) g.roundRect(xc(i) - bw / 2, top, bw, h, [4, 4, 0, 0]);
        else g.rect(xc(i) - bw / 2, top, bw, h);
        g.fill();
      });
    } else {
      g.strokeStyle = col.accent;
      g.lineWidth = 2;
      g.lineJoin = 'round';
      g.beginPath();
      let started = false;
      vals.forEach((v, i) => {
        if (v === null) { started = false; return; }
        if (!started) { g.moveTo(xc(i), y(v)); started = true; } else g.lineTo(xc(i), y(v));
      });
      g.stroke();
      vals.forEach((v, i) => {
        if (v === null) return;
        g.beginPath();
        g.arc(xc(i), y(v), ch.hover === i ? 6 : 4.5, 0, Math.PI * 2);
        g.fillStyle = col.accent;
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = col.surface;
        g.stroke();
      });
    }

    // Referenzlinie (Tagesziel)
    if (ch.ref) {
      const r = ch.ref();
      const yy = Math.round(y(r.value)) + 0.5;
      g.strokeStyle = col.text;
      g.lineWidth = 1;
      g.setLineDash([4, 4]);
      g.beginPath(); g.moveTo(PAD.l, yy); g.lineTo(W - PAD.r, yy); g.stroke();
      g.setLineDash([]);
    }
  }

  // Tooltip: ganze Tagesspalte ist Trefferfläche (größer als der Balken)
  charts.forEach((ch) => {
    const tip = ch.canvas.parentElement.querySelector('.tooltip');
    function move(e) {
      if (!ch.geo || !data) return;
      const r = ch.canvas.getBoundingClientRect();
      const i = Math.floor((e.clientX - r.left - PAD.l) / ch.geo.slot);
      if (i < 0 || i >= data.days.length) { leave(); return; }
      if (ch.hover !== i) { ch.hover = i; drawChart(ch); }
      const d = data.days[i];
      tip.innerHTML = `<strong>${d.isToday ? 'Heute' : fmtDay(d)}</strong><br>${ch.tip(d)}`;
      tip.hidden = false;
      const x = ch.geo.xc(i);
      const tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(r.width - tw, x - tw / 2)) + 'px';
      tip.style.top = '0px';
    }
    function leave() {
      tip.hidden = true;
      if (ch.hover != null) { ch.hover = null; drawChart(ch); }
    }
    ch.canvas.addEventListener('pointermove', move);
    ch.canvas.addEventListener('pointerdown', move);
    ch.canvas.addEventListener('pointerleave', leave);
    new ResizeObserver(() => { if (data && !root.hidden) drawChart(ch); }).observe(ch.canvas);
  });

  SK.on('view', (v) => { if (v === 'progress') render(); });
  // Nach einer Synchronisation neu zeichnen, falls Fortschritt gerade offen ist
  window.addEventListener('sk-synced', () => { if (SK.view === 'progress') render(); });
  SK.on('settings', drawCharts);
})();
