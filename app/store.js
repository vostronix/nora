/* Lokale Speicherung: Übungseinheiten & Übungsergebnisse (localStorage),
 * Aufnahmen inkl. Audio (IndexedDB). Nichts verlässt das Gerät. */
(function () {
  'use strict';

  const KEYS = { sessions: 'sk-sessions', exercises: 'sk-exercises', goal: 'sk-goal' };

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch (_) { return []; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) { /* Speicher voll */ }
  }

  function dayKey(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* ---------- IndexedDB ---------- */
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('stimmklar', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('recordings', { keyPath: 'id', autoIncrement: true });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('recordings', mode);
      const req = fn(t.objectStore('recordings'));
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = () => reject(t.error);
    });
  }

  window.Store = {
    dayKey,

    sessions: () => read(KEYS.sessions),
    addSession(s) {
      const all = read(KEYS.sessions);
      all.push(s);
      write(KEYS.sessions, all);
    },

    exercises: () => read(KEYS.exercises),
    addExercise(e) {
      const all = read(KEYS.exercises);
      all.push(e);
      if (all.length > 300) all.splice(0, all.length - 300);
      write(KEYS.exercises, all);
    },

    goal: () => +localStorage.getItem(KEYS.goal) || 10,
    setGoal: (min) => localStorage.setItem(KEYS.goal, String(min)),

    addRecording: (rec) => tx('readwrite', (s) => s.add(rec)),
    recordings: async () => {
      const all = (await tx('readonly', (s) => s.getAll())) || [];
      return all.sort((a, b) => a.ts - b.ts);
    },
    deleteRecording: (id) => tx('readwrite', (s) => s.delete(id)),

    async clearAll() {
      localStorage.removeItem(KEYS.sessions);
      localStorage.removeItem(KEYS.exercises);
      await tx('readwrite', (s) => s.clear());
    },
  };
})();
