/* Lädt alle Inhalte (Übungen, Wörter, Sätze, Voreinstellungen, Texte) aus data/content.json.
 * window.Content ist ein Promise → { presets, info, feedback, exercises } oder Fehler mit verständlicher Meldung. */
(function () {
  'use strict';

  const URL_ = 'data/content.json';
  const TYPES = ['hold', 'siren', 'read'];

  // Gruppen { "Name": [...] } oder einfache Liste → flache Liste ohne leere Einträge
  function flatten(items) {
    const list = Array.isArray(items) ? items : Object.values(items || {}).flat();
    return list.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
  }

  function fill(text, vars) {
    return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  }

  function normalize(raw) {
    const warnings = [];

    const presets = (Array.isArray(raw.presets) ? raw.presets : []).filter((p, i) => {
      const ok = p && p.label && Number.isFinite(p.target) && Number.isFinite(p.tolerance);
      if (!ok) warnings.push('presets[' + i + '] braucht "label", "target" und "tolerance" (Zahlen).');
      return ok;
    });

    const exercises = (Array.isArray(raw.exercises) ? raw.exercises : []).filter((e, i) => {
      const where = 'Übung ' + (e && e.name ? '„' + e.name + '“' : '#' + (i + 1));
      if (!e || !e.id || !e.name) { warnings.push(where + ': "id" und "name" fehlen.'); return false; }
      if (!TYPES.includes(e.type)) { warnings.push(where + ': "type" muss ' + TYPES.join(', ') + ' sein.'); return false; }
      if (e.type === 'read') {
        e.items = flatten(e.items);
        if (!e.items.length) { warnings.push(where + ': "items" ist leer.'); return false; }
        e.perRound = Math.max(1, Math.min(e.items.length, Math.round(e.perRound) || e.items.length));
      }
      if (e.type === 'hold') {
        e.repetitions = Math.round(e.repetitions) || 3;
        e.seconds = +e.seconds || 5;
      }
      if (e.type === 'siren') {
        e.seconds = +e.seconds || 30;
        e.periodSeconds = +e.periodSeconds || 6;
        e.semitones = +e.semitones || 4;
      }
      const vars = { n: e.perRound, repetitions: e.repetitions, seconds: e.seconds };
      e.short = fill(e.short, vars);
      e.description = fill(e.description, vars);
      e.icon = e.icon || '•';
      return true;
    });

    const fb = raw.feedback || {};
    const feedback = {
      noVoice: fb.noVoice || 'Wir haben kaum Stimme gehört.',
      levels: (Array.isArray(fb.levels) ? fb.levels : [])
        .filter((l) => l && Number.isFinite(l.minPercent) && l.text)
        .sort((a, b) => b.minPercent - a.minPercent),
    };

    const info = raw.info && Array.isArray(raw.info.items) ? raw.info : { title: '', items: [] };

    warnings.forEach((w) => console.warn('[content.json] ' + w));
    return { presets, info, feedback, exercises, warnings };
  }

  window.Content = fetch(URL_, { cache: 'no-cache' })
    .then((res) => {
      if (!res.ok) throw new Error('Datei nicht gefunden (' + res.status + ').');
      return res.text();
    })
    .then((text) => {
      try {
        return normalize(JSON.parse(text));
      } catch (err) {
        // Zeile des Tippfehlers ermitteln, falls der Browser eine Position nennt
        const m = /position (\d+)/i.exec(err.message);
        const line = m ? text.slice(0, +m[1]).split('\n').length : null;
        throw new Error('Tippfehler in content.json' + (line ? ' (ungefähr Zeile ' + line + ')' : '') + ': ' + err.message);
      }
    })
    .catch((err) => {
      const msg = location.protocol === 'file:'
        ? 'Die Inhalte können nur geladen werden, wenn die App über einen Webserver läuft (http:// oder https://).'
        : err.message;
      console.error('[content.json] ' + msg);
      throw new Error(msg);
    });

  // Kleine Hilfe für Texte: HTML entschärfen, **fett** erlauben
  window.Content.format = (s) => String(s)
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
})();
