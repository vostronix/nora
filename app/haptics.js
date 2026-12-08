/* Haptisches Feedback: Auf Mobilgeräten vibriert das Gerät, wenn die Stimme
 * eine Weile außerhalb des Zielbereichs liegt.
 *   zu tief  → zwei kurze Impulse („hoch!“)
 *   zu hoch  → ein langer Impuls („runter!“)
 *   zurück im Ziel → ein ganz kurzes Tippen als Bestätigung
 * Bei der Sirenen-Übung zählt die Führungslinie statt des festen Zielbereichs.
 * Außerdem: kurzes Tippen bei Buttons, Tabs, Schaltern und Menüs (eigener Schalter).
 * Nutzt die Vibration API (Android-Browser). Safari auf dem iPhone unterstützt
 * sie nicht – dort wird der Schalter mit Hinweis deaktiviert. */
(function () {
  'use strict';

  const KEY = 'sk-haptic';
  const DELAY_MS = 350;     // erst vibrieren, wenn man so lange daneben liegt (kein Zappeln bei kurzen Ausreißern)
  const REPEAT_MS = 1200;   // höchstens so oft erneut vibrieren, solange man daneben bleibt
  const PATTERN_LOW = [35, 70, 35];
  const PATTERN_HIGH = [110];
  const PATTERN_BACK = [12];

  const toggle = document.getElementById('hapticToggle');
  const wrap = document.getElementById('hapticField');
  const hint = document.getElementById('hapticHint');

  const touch = window.matchMedia('(pointer: coarse)').matches;
  const supported = typeof navigator.vibrate === 'function' && touch;

  // Desktop (kein Vibrationsmotor): Einstellung gar nicht anzeigen.
  if (!touch) { if (wrap) wrap.hidden = true; return; }

  let enabled = supported && localStorage.getItem(KEY) !== 'off';
  if (toggle) {
    toggle.checked = enabled;
    toggle.disabled = !supported;
    const tapToggleEl = document.getElementById('hapticTapToggle');
    if (tapToggleEl && !supported) { tapToggleEl.checked = false; tapToggleEl.disabled = true; }
    if (!supported && hint) {
      hint.textContent = 'Dein Browser unterstützt keine Vibration (z. B. Safari auf dem iPhone).';
    }
    toggle.addEventListener('change', () => {
      enabled = toggle.checked;
      localStorage.setItem(KEY, enabled ? 'on' : 'off');
      if (enabled) navigator.vibrate(PATTERN_BACK); // kurze Probe beim Einschalten
    });
  }
  if (!supported) return;

  /* ---------- Tipp-Feedback für Buttons, Tabs, Schalter und Menüs ---------- */
  const TAP_KEY = 'sk-haptic-tap';
  const TAP = 'button, [role="tab"], [role="switch"], [role="button"], input[type="checkbox"], input[type="radio"], select, summary, a[href]';
  const tapToggle = document.getElementById('hapticTapToggle');
  let tapEnabled = localStorage.getItem(TAP_KEY) !== 'off';
  if (tapToggle) {
    tapToggle.checked = tapEnabled;
    tapToggle.addEventListener('change', () => {
      tapEnabled = tapToggle.checked;
      localStorage.setItem(TAP_KEY, tapEnabled ? 'on' : 'off');
    });
  }
  let lastTap = 0;
  document.addEventListener('click', (e) => {
    if (!tapEnabled || !(e.target instanceof Element)) return;
    const hit = e.target.closest(TAP);
    if (!hit || hit.matches(':disabled, [aria-disabled="true"]')) return;
    // Klick auf ein Label löst einen zweiten Klick am Schalter aus: nur einmal vibrieren
    if (e.timeStamp - lastTap < 60) return;
    lastTap = e.timeStamp;
    // Starten/Stoppen des Mikrofons etwas deutlicher als normale Buttons
    navigator.vibrate(hit.id === 'startBtn' ? 20 : 10);
  });

  let outSince = null;   // seit wann außerhalb (nur während Stimme erkannt wird)
  let lastBuzz = 0;
  let buzzed = false;    // wurde in dieser Abweichung schon vibriert? → Bestätigung beim Zurückkehren

  function reset() { outSince = null; buzzed = false; }

  // Richtung der Abweichung: -1 zu tief, 1 zu hoch, 0 im Ziel, null = nichts zu bewerten
  function direction(hz, now) {
    if (SK.guide) {
      const g = SK.guide(now);
      if (g === null) return null;
      if (SK.guideHit(SK.guide, hz, now)) return 0;
      return hz < g ? -1 : 1;
    }
    if (SK.isIn(hz)) return 0;
    return hz < SK.lo() ? -1 : 1;
  }

  SK.on('frame', (f) => {
    if (!enabled || document.hidden) return;
    if (f.hz === null) { outSince = null; return; } // Pause/Stille: nicht vibrieren
    const dir = direction(f.hz, f.now);
    if (dir === null) { reset(); return; }

    if (dir === 0) {
      if (buzzed) navigator.vibrate(PATTERN_BACK);
      reset();
      return;
    }

    if (outSince === null) outSince = f.now;
    if (f.now - outSince >= DELAY_MS && f.now - lastBuzz >= REPEAT_MS) {
      navigator.vibrate(dir < 0 ? PATTERN_LOW : PATTERN_HIGH);
      lastBuzz = f.now;
      buzzed = true;
    }
  });

  SK.on('stop', () => { navigator.vibrate(0); reset(); });
})();
