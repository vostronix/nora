/* Geführte Übungen: Ton halten, Sirene, Wörter, Zählen & Tage, Sätze lesen */
(function () {
  'use strict';

  const panel = document.getElementById('exercisePanel');

  /* Inhalte kommen aus data/content.json (siehe content.js) */
  let content = null;       // { exercises, feedback, ... }
  let loadError = null;
  const byId = (id) => content.exercises.find((e) => e.id === id);

  function sample(arr, n) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, n);
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (inT, voiced) => (voiced > 0.3 ? Math.round((inT / voiced) * 100) : null);

  /* ---------- Ablauf ---------- */
  let run = null;    // aktive Übung
  let offFrame = null;

  function showPicker() {
    cleanup();
    if (!content) {
      panel.innerHTML = loadError
        ? `<h2>Übungen konnten nicht geladen werden</h2><p class="error">${esc(loadError)}</p>`
        : '<h2>Geführte Übungen</h2><p class="muted">Übungen werden geladen …</p>';
      return;
    }
    panel.innerHTML = `
      <h2>Geführte Übungen</h2>
      <p class="muted">Wähle eine Übung. Das Mikrofon startet automatisch, dein Zielbereich gilt für alle Übungen.</p>
      <div class="ex-grid">
        ${content.exercises.map((ex) => `
          <button class="ex-card" type="button" data-ex="${esc(ex.id)}">
            <span class="ex-icon" aria-hidden="true">${esc(ex.icon)}</span>
            <span class="ex-name">${esc(ex.name)}</span>
            <span class="ex-short">${esc(ex.short)}</span>
          </button>`).join('')}
      </div>`;
    panel.querySelectorAll('.ex-card').forEach((b) => b.addEventListener('click', () => begin(b.dataset.ex)));
  }

  async function begin(id) {
    const ex = byId(id);
    if (!ex) return;
    if (!(await SK.start())) return;
    cleanup();
    run = { id, ex, voiced: 0, inTarget: 0, startedAt: performance.now() };
    if (ex.type === 'hold') setupHold();
    else if (ex.type === 'siren') setupSiren();
    else setupRead();
    offFrame = SK.on('frame', (f) => run && run.onFrame(f));
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function header(extra) {
    return `
      <div class="ex-head">
        <h2>${esc(run.ex.name)}</h2>
        <button class="link-btn" type="button" data-action="cancel">Abbrechen</button>
      </div>
      <p class="muted">${esc(run.ex.description)}</p>
      ${extra || ''}`;
  }

  function bindCommon() {
    panel.querySelector('[data-action="cancel"]').addEventListener('click', showPicker);
  }

  function track(f) {
    if (f.hz === null) return;
    run.voiced += f.dt;
    if (f.inTarget) run.inTarget += f.dt;
  }

  /* --- Ton halten --- */
  function setupHold() {
    const REPS = run.ex.repetitions, HOLD = run.ex.seconds, GRACE_MS = 300;
    let reps = 0, held = 0, lastIn = 0, pauseUntil = 0;
    const C = 2 * Math.PI * 52;
    panel.innerHTML = header(`
      <div class="hold">
        <svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="52" class="ring-bg"/>
          <circle cx="60" cy="60" r="52" class="ring-fg" stroke-dasharray="${C}" stroke-dashoffset="${C}"/>
        </svg>
        <div class="ring-label"><strong id="holdSec">0,0</strong><span>von ${String(HOLD).replace('.', ',')} s</span></div>
      </div>
      <p class="ex-progress" aria-live="polite">Durchgang <strong id="holdRep">1</strong> von ${REPS}</p>`);
    bindCommon();
    const fg = panel.querySelector('.ring-fg');
    const sec = panel.querySelector('#holdSec');
    const rep = panel.querySelector('#holdRep');

    run.onFrame = (f) => {
      track(f);
      if (f.now < pauseUntil) return;
      if (f.inTarget) { held += f.dt; lastIn = f.now; }
      else if (f.now - lastIn > GRACE_MS) held = 0;

      if (held >= HOLD) {
        reps++;
        held = 0;
        panel.querySelector('.hold').classList.add('done');
        setTimeout(() => panel.querySelector('.hold') && panel.querySelector('.hold').classList.remove('done'), 700);
        if (reps >= REPS) {
          finish({ detail: 'Geschafft in ' + Math.round((f.now - run.startedAt) / 1000) + ' s' });
          return;
        }
        pauseUntil = f.now + 1200; // kurze Atempause
        rep.textContent = reps + 1;
      }
      fg.style.strokeDashoffset = C * (1 - held / HOLD);
      sec.textContent = held.toFixed(1).replace('.', ',');
    };
  }

  /* --- Sirene --- */
  function setupSiren() {
    const COUNTDOWN = 3000;
    const DURATION = run.ex.seconds * 1000, PERIOD = run.ex.periodSeconds * 1000, SEMITONES = run.ex.semitones;
    const t0 = performance.now() + COUNTDOWN;
    const target = SK.settings.target;
    SK.guide = (t) => {
      if (t < t0 - COUNTDOWN) return null;
      if (t > t0 + DURATION) return null;
      if (t < t0) return target;
      // Startet in der Mitte, erst aufwärts
      return target * Math.pow(2, (SEMITONES * Math.sin((2 * Math.PI * (t - t0)) / PERIOD)) / 12);
    };
    let hit = 0, voiced = 0;
    panel.innerHTML = header(`
      <div class="siren-status">
        <span class="big-count" id="sirenCount" aria-live="polite">3</span>
        <span class="muted" id="sirenHint">Gleich geht's los – atme ruhig ein.</span>
      </div>
      <div class="bar" aria-hidden="true"><span id="sirenBar"></span></div>
      <p class="ex-progress">Treffer: <strong id="sirenHit">–</strong></p>`);
    bindCommon();
    const count = panel.querySelector('#sirenCount');
    const hint = panel.querySelector('#sirenHint');
    const bar = panel.querySelector('#sirenBar');
    const hitEl = panel.querySelector('#sirenHit');

    run.onFrame = (f) => {
      if (f.now < t0) {
        count.textContent = Math.ceil((t0 - f.now) / 1000);
        return;
      }
      const elapsed = f.now - t0;
      if (elapsed > DURATION) {
        run.voiced = voiced; run.inTarget = hit; // Wertung = Treffer der Linie
        finish({ detail: run.ex.seconds + ' s ' + run.ex.name });
        return;
      }
      count.textContent = Math.ceil((DURATION - elapsed) / 1000) + ' s';
      hint.textContent = 'Folge der Linie';
      bar.style.width = (elapsed / DURATION) * 100 + '%';
      if (f.hz !== null) {
        voiced += f.dt;
        if (SK.guideHit(SK.guide, f.hz, f.now)) hit += f.dt;
      }
      const p = pct(hit, voiced);
      hitEl.textContent = p === null ? '–' : p + ' %';
    };
  }

  /* --- Lesen (Wörter, Reihen, Sätze) --- */
  function setupRead() {
    const items = sample(run.ex.items, run.ex.perRound).map((text) => ({ text, voiced: 0, inTarget: 0 }));
    let idx = 0;
    panel.innerHTML = header(`
      <div class="read-item" aria-live="polite"><span id="readText"></span></div>
      <div class="read-foot">
        <span class="ex-progress"><strong id="readIdx">1</strong> / ${items.length} · im Ziel: <strong id="readPct">–</strong></span>
        <button class="btn btn-primary btn-small" type="button" id="readNext">Weiter</button>
      </div>
      <p class="hint">Tipp: Mit der Leertaste geht es auch weiter.</p>`);
    bindCommon();
    const text = panel.querySelector('#readText');
    const idxEl = panel.querySelector('#readIdx');
    const pctEl = panel.querySelector('#readPct');
    const nextBtn = panel.querySelector('#readNext');

    function show() {
      text.textContent = items[idx].text;
      text.parentElement.classList.toggle('long', items[idx].text.length > 24);
      idxEl.textContent = idx + 1;
      pctEl.textContent = '–';
      nextBtn.textContent = idx === items.length - 1 ? 'Fertig' : 'Weiter';
    }
    function next() {
      if (idx < items.length - 1) { idx++; show(); return; }
      const rows = items.map((it) => ({ label: it.text, value: pct(it.inTarget, it.voiced) }));
      finish({ rows, detail: items.length + ' × ' + run.ex.name });
    }
    nextBtn.addEventListener('click', next);
    run.onKey = (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !/INPUT|BUTTON|SUMMARY|SELECT/.test(e.target.tagName)) {
        e.preventDefault();
        next();
      }
    };
    run.onFrame = (f) => {
      track(f);
      const it = items[idx];
      if (f.hz !== null) {
        it.voiced += f.dt;
        if (f.inTarget) it.inTarget += f.dt;
      }
      const p = pct(it.inTarget, it.voiced);
      pctEl.textContent = p === null ? '–' : p + ' %';
    };
    show();
  }

  /* --- Ergebnis --- */
  function finish({ rows, detail }) {
    const { id, ex } = run;
    const score = pct(run.inTarget, run.voiced);
    cleanup();
    Store.addExercise({ ts: Date.now(), type: id, name: ex.name, score, detail, target: SK.settings.target });

    const fb = content.feedback;
    const level = score === null ? null : fb.levels.find((l) => score >= l.minPercent);
    const verdict = score === null ? fb.noVoice : level ? level.text : '';
    const label = ex.type === 'siren' ? 'auf der Linie' : 'im Zielbereich';

    panel.innerHTML = `
      <div class="ex-head"><h2>${esc(ex.name)} – geschafft</h2></div>
      <div class="result">
        <div class="result-score"><strong>${score === null ? '–' : score + ' %'}</strong><span>${label}</span></div>
        <p>${esc(verdict)}<br><span class="muted">${esc(detail || '')}</span></p>
      </div>
      ${rows ? `<ul class="result-list">${rows.map((r) => `
        <li><span>${esc(r.label)}</span><strong>${r.value === null ? '–' : r.value + ' %'}</strong></li>`).join('')}</ul>` : ''}
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="again">Nochmal</button>
        <button class="btn btn-secondary" type="button" data-action="pick">Andere Übung</button>
      </div>`;
    panel.querySelector('[data-action="again"]').addEventListener('click', () => begin(id));
    panel.querySelector('[data-action="pick"]').addEventListener('click', showPicker);
  }

  function cleanup() {
    if (offFrame) offFrame();
    offFrame = null;
    run = null;
    SK.guide = null;
  }

  document.addEventListener('keydown', (e) => { if (run && run.onKey) run.onKey(e); });

  // Mikrofon gestoppt oder Ansicht gewechselt → laufende Übung abbrechen
  SK.on('stop', () => { if (run) showPicker(); });
  SK.on('view', (v) => { if (v === 'exercise') { if (!run) showPicker(); } else if (run) showPicker(); });

  showPicker(); // „wird geladen …“
  Content
    .then((c) => { content = c; })
    .catch((err) => { loadError = err.message; })
    .then(() => { if (!run) showPicker(); });
})();
