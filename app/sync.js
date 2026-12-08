/* AT-Protocol-Login (Bluesky & Co.) und Synchronisierung.
 *
 * Login per OAuth (@atproto/oauth-client-browser, gebündelt in vendor/). Die App
 * sieht nie ein Passwort; die Berechtigung ist auf die vier App-Sammlungen und
 * Audio-Dateien beschränkt (kein Posten, kein Lesen von Nachrichten).
 *
 * Abgeglichen werden Übungseinheiten, Übungsergebnisse, Einstellungen und
 * (abschaltbar) Aufnahmen. ACHTUNG: Daten im AT-Protocol-Konto (PDS) sind
 * öffentlich lesbar – darauf weist der Dialog vor dem Login deutlich hin.
 *
 * Abgleich je Sammlung über eine Liste „bekannter“ Einträge (pro Konto):
 *   nur im Konto  + bekannt   → wurde hier gelöscht   → im Konto löschen
 *   nur im Konto  + unbekannt → neu von anderem Gerät → hier übernehmen
 *   nur hier      + bekannt   → anderswo gelöscht     → hier löschen
 *   nur hier      + unbekannt → neu auf diesem Gerät  → hochladen
 * Einstellungen: Drei-Wege-Vergleich gegen den Stand des letzten Abgleichs. */
import { BrowserOAuthClient, buildAtprotoLoopbackClientId } from './vendor/atproto-oauth.js';

const NS = 'io.github.vostronix.stimmklar';
const COL = {
  session: NS + '.session',
  exercise: NS + '.exercise',
  recording: NS + '.recording',
  settings: NS + '.settings',
};
const CHAT_SERVICE = 'did:web:api.bsky.chat#bsky_chat';
const CHAT_METHODS = ['getConvoForMembers', 'getConvo', 'getMessages', 'sendMessage', 'updateRead'].map((m) => 'chat.bsky.convo.' + m);
const SCOPE = ['atproto', ...Object.values(COL).map((c) => 'repo:' + c), 'blob:audio/*',
  'rpc?' + CHAT_METHODS.map((m) => 'lxm=' + m).join('&') + '&aud=' + encodeURIComponent(CHAT_SERVICE)].join(' ');
const HANDLE_RESOLVER = 'https://bsky.social';
const PUBLIC_API = 'https://public.api.bsky.app';
const STATE_KEY = 'sk-sync';
const WRITE_BATCH = 50; // applyWrites erlaubt bis zu 200 Schreibvorgänge pro Aufruf

const $ = (id) => document.getElementById(id);
const ui = {
  btn: $('accountBtn'), btnImg: $('accountBtnImg'),
  dialog: $('accountDialog'),
  out: $('accountOut'), in: $('accountIn'),
  form: $('loginForm'), handle: $('handleInput'), loginBtn: $('loginBtn'),
  avatar: $('accountAvatar'), name: $('accountName'), handleOut: $('accountHandle'),
  status: $('syncStatus'), recToggle: $('syncRecToggle'), syncToggle: $('syncToggle'), optIn: $('syncOptIn'),
  syncNow: $('syncNowBtn'), logout: $('logoutBtn'), wipe: $('wipeRemoteBtn'),
  error: $('accountError'),
};

let client = null;
let session = null;
let profile = null;
let syncing = false;
let again = false;
let timer = 0;

/* ---------- Gespeicherter Abgleich-Zustand (pro Konto) ---------- */
function loadState() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY) || '{}'); } catch (_) { return {}; }
}
function saveState(st) { localStorage.setItem(STATE_KEY, JSON.stringify(st)); }
function accountState() {
  const st = loadState();
  if (!session) return null;
  if (st.did !== session.did) {
    // Anderes Konto: nichts von früher übernehmen (sonst würden Einträge fälschlich gelöscht)
    // Beim Login gewählt: Übungsdaten synchronisieren ja/nein (Standard: ja)
    const optIn = localStorage.getItem('sk-sync-optin');
    localStorage.removeItem('sk-sync-optin');
    const fresh = { did: session.did, known: {}, base: null, lastSync: 0, recordings: st.recordings ?? true, enabled: optIn !== '0' };
    saveState(fresh);
    return fresh;
  }
  st.known = st.known || {};
  return st;
}

/* ---------- Anzeige ---------- */
function showError(msg) {
  ui.error.textContent = msg || '';
  ui.error.hidden = !msg;
}
function setStatus(text) { ui.status.textContent = text; }

function fmtTime(ts) {
  return new Date(ts).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function render() {
  announce();
  const on = !!session;
  ui.out.hidden = on;
  ui.in.hidden = !on;
  ui.btn.classList.toggle('signed-in', on);
  ui.btn.setAttribute('aria-label', on ? 'Konto & Synchronisierung (angemeldet)' : 'Mit Bluesky anmelden');
  const avatar = on && profile && profile.avatar;
  ui.btnImg.hidden = !avatar;
  if (avatar) ui.btnImg.src = profile.avatar;
  if (!on) return;

  ui.name.textContent = (profile && profile.displayName) || (profile && profile.handle ? '@' + profile.handle : session.did);
  ui.handleOut.textContent = profile && profile.handle ? '@' + profile.handle : session.did;
  ui.avatar.hidden = !avatar;
  if (avatar) ui.avatar.src = profile.avatar;
  const st = accountState();
  const enabled = st.enabled !== false;
  ui.syncToggle.checked = enabled;
  ui.recToggle.checked = st.recordings !== false;
  ui.recToggle.disabled = !enabled;
  ui.syncNow.hidden = !enabled;
  if (!syncing) {
    setStatus(!enabled ? 'Synchronisierung ist aus – deine Übungsdaten bleiben nur auf diesem Gerät.'
      : st.lastSync ? 'Zuletzt synchronisiert: ' + fmtTime(st.lastSync) : 'Noch nicht synchronisiert.');
  }
}

// Andere Module (Chat) über Anmeldung/Abmeldung informieren
let announcedDid = null;
function announce() {
  const did = session ? session.did : null;
  if (did === announcedDid) return;
  announcedDid = did;
  window.dispatchEvent(new CustomEvent('sk-auth', { detail: { did } }));
}

function setSyncing(on) {
  syncing = on;
  ui.btn.classList.toggle('syncing', on);
  ui.syncNow.disabled = on;
  if (on) setStatus('Synchronisiere …');
}

/* ---------- XRPC über die angemeldete Sitzung (DPoP-signiert) ---------- */
async function xrpc(method, params, body, contentType) {
  const qs = params ? '?' + new URLSearchParams(params) : '';
  const init = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': contentType || 'application/json' },
    body: contentType ? body : JSON.stringify(body),
  };
  const res = await session.fetchHandler('/xrpc/' + method + qs, init);
  if (!res.ok) {
    let detail = '';
    try { const j = await res.json(); detail = j.message || j.error || ''; } catch (_) { /* kein JSON */ }
    const err = new Error(method + ': HTTP ' + res.status + (detail ? ' – ' + detail : ''));
    err.status = res.status;
    throw err;
  }
  return res;
}

async function listAll(collection) {
  const out = [];
  let cursor;
  do {
    const params = { repo: session.did, collection, limit: '100' };
    if (cursor) params.cursor = cursor;
    const data = await (await xrpc('com.atproto.repo.listRecords', params)).json();
    out.push(...(data.records || []));
    cursor = data.records && data.records.length ? data.cursor : undefined;
  } while (cursor);
  return out;
}

const rkeyOf = (uri) => String(uri).split('/').pop();

async function applyWrites(writes) {
  for (let i = 0; i < writes.length; i += WRITE_BATCH) {
    await xrpc('com.atproto.repo.applyWrites', null, { repo: session.did, writes: writes.slice(i, i + WRITE_BATCH) });
  }
}
const create = (collection, rkey, value) => ({ $type: 'com.atproto.repo.applyWrites#create', collection, rkey, value });
const del = (collection, rkey) => ({ $type: 'com.atproto.repo.applyWrites#delete', collection, rkey });

/* ---------- Umwandlung lokal ⇄ Record (AT Protocol kennt keine Kommazahlen) ---------- */
const iso = (ts) => new Date(ts).toISOString();
const int = (n) => Math.round(+n || 0);

const toRemote = {
  session: (s) => ({
    $type: COL.session, createdAt: iso(s.ts), ts: int(s.ts), duration: int(s.duration),
    voicedMs: int(s.voiced * 1000), inTargetMs: int(s.inTarget * 1000),
    sum: int(s.sum), count: int(s.count), target: int(s.target), tol: int(s.tol),
  }),
  exercise: (e) => {
    const r = { $type: COL.exercise, createdAt: iso(e.ts), ts: int(e.ts), type: String(e.type || ''), name: String(e.name || ''), target: int(e.target) };
    if (Number.isFinite(e.score)) r.score = int(e.score);
    if (e.detail) r.detail = String(e.detail);
    return r;
  },
};
const fromRemote = {
  session: (v) => ({
    ts: v.ts, duration: v.duration, voiced: v.voicedMs / 1000, inTarget: v.inTargetMs / 1000,
    sum: v.sum, count: v.count, target: v.target, tol: v.tol,
  }),
  exercise: (v) => ({ ts: v.ts, type: v.type, name: v.name, score: Number.isFinite(v.score) ? v.score : null, detail: v.detail, target: v.target }),
};

/* ---------- Abgleich: Einträge (Sitzungen & Übungen) ---------- */
async function syncList(kind, st, getLocal, setLocal) {
  const local = getLocal();
  const collection = COL[kind];
  const known = new Set(st.known[kind] || []);
  const remote = new Map((await listAll(collection)).map((r) => [rkeyOf(r.uri), r.value]));
  const localMap = new Map(local.map((x) => [String(x.ts), x]));

  const writes = [];
  const result = new Map();
  for (const [k, v] of remote) {
    if (localMap.has(k)) result.set(k, localMap.get(k));
    else if (known.has(k)) writes.push(del(collection, k));      // hier gelöscht
    else if (v && Number.isFinite(v.ts)) result.set(k, fromRemote[kind](v)); // neu von anderswo
  }
  let localChanged = false;
  for (const [k, x] of localMap) {
    if (remote.has(k)) continue;
    if (known.has(k)) { localChanged = true; continue; }          // anderswo gelöscht
    writes.push(create(collection, k, toRemote[kind](x)));        // neu hier
    result.set(k, x);
  }
  if (result.size !== localMap.size) localChanged = true;

  await applyWrites(writes);
  if (localChanged) {
    // Während des Abgleichs neu hinzugekommene Einträge nicht verlieren
    const fresh = getLocal().filter((x) => !localMap.has(String(x.ts)) && !result.has(String(x.ts)));
    setLocal([...result.values(), ...fresh]);
  }
  st.known[kind] = [...result.keys()];
  return localChanged;
}

/* ---------- Abgleich: Aufnahmen (Audio als Blob) ---------- */
async function syncRecordings(st) {
  const collection = COL.recording;
  const known = new Set(st.known.recording || []);
  const remote = new Map((await listAll(collection)).map((r) => [rkeyOf(r.uri), r.value]));
  const local = await Store.recordings();
  const localMap = new Map(local.map((x) => [String(x.ts), x]));
  const finalKeys = new Set();
  let localChanged = false;
  const writes = [];

  for (const [k, v] of remote) {
    if (localMap.has(k)) { finalKeys.add(k); continue; }
    if (known.has(k)) { writes.push(del(collection, k)); continue; }
    // Neu von einem anderen Gerät: Audio laden und lokal speichern
    const cid = v && v.audio && v.audio.ref && v.audio.ref.$link;
    if (!cid) continue;
    const res = await xrpc('com.atproto.sync.getBlob', { did: session.did, cid });
    const blob = await res.blob();
    const track = (v.trackT || []).map((t, i) => ({ t, hz: v.trackHz10 && v.trackHz10[i] ? v.trackHz10[i] / 10 : null }));
    await Store.addRecording({
      ts: v.ts, duration: v.duration, mime: v.mime || v.audio.mimeType, blob, track,
      avg: Number.isFinite(v.avg) ? v.avg : null, inPct: Number.isFinite(v.inPct) ? v.inPct : null,
      target: v.target, tol: v.tol,
    }, true);
    finalKeys.add(k);
    localChanged = true;
  }

  for (const [k, x] of localMap) {
    if (remote.has(k)) continue;
    if (known.has(k)) { await Store.deleteRecording(x.id, true); localChanged = true; continue; }
    const mime = String(x.mime || x.blob.type || 'audio/webm').split(';')[0];
    const up = await (await xrpc('com.atproto.repo.uploadBlob', null, x.blob, mime)).json();
    const value = {
      $type: collection, createdAt: iso(x.ts), ts: int(x.ts), duration: int(x.duration), mime, audio: up.blob,
      trackT: (x.track || []).map((p) => int(p.t)),
      trackHz10: (x.track || []).map((p) => (p.hz === null ? 0 : int(p.hz * 10))),
      target: int(x.target), tol: int(x.tol),
    };
    if (Number.isFinite(x.avg)) value.avg = int(x.avg);
    if (Number.isFinite(x.inPct)) value.inPct = int(x.inPct);
    writes.push(create(collection, k, value));
    finalKeys.add(k);
    // Hochgeladene Audiodateien zeitnah per Record verankern (sonst räumt der Server sie weg)
    if (writes.length >= 10) await applyWrites(writes.splice(0));
  }

  await applyWrites(writes);
  st.known.recording = [...finalKeys];
  return localChanged;
}

/* ---------- Abgleich: Einstellungen ---------- */
function localSettings() {
  return { target: SK.settings.target, tol: SK.settings.tol, sens: SK.settings.sens, goal: Store.goal() };
}
const sameSettings = (a, b) => !!a && !!b && ['target', 'tol', 'sens', 'goal'].every((k) => a[k] === b[k]);

async function fetchSettings() {
  try {
    return (await (await xrpc('com.atproto.repo.getRecord', { repo: session.did, collection: COL.settings, rkey: 'self' })).json()).value;
  } catch (e) {
    if (e.status === 400 || e.status === 404) return null; // „RecordNotFound“ = noch keine Einstellungen im Konto
    throw e;
  }
}

async function syncSettings(st, remote) {
  const local = localSettings();
  const base = st.base;
  const localChanged = !sameSettings(local, base);
  const remoteChanged = remote && !sameSettings(remote, base);

  if (remote && remoteChanged && !localChanged) {
    SK.applySettings(remote);
    if (Number.isFinite(remote.goal)) Store.setGoal(remote.goal, true);
    st.base = localSettings();
    return true;
  }
  if (!remote || localChanged) {
    await xrpc('com.atproto.repo.putRecord', null, {
      repo: session.did, collection: COL.settings, rkey: 'self',
      record: { $type: COL.settings, updatedAt: new Date().toISOString(), ...local },
    });
  }
  st.base = local;
  return false;
}

/* ---------- Ein vollständiger Abgleich ---------- */
async function syncNow() {
  if (!session) return;
  if (accountState().enabled === false) return;
  if (syncing) { again = true; return; }
  if (!navigator.onLine) { setStatus('Offline – wird synchronisiert, sobald du wieder online bist.'); return; }
  clearTimeout(timer);
  setSyncing(true);
  showError('');
  let changed = false;
  try {
    const st = accountState();
    const remoteSettings = await fetchSettings();
    if (remoteSettings && remoteSettings.wipedAt && st.lastSync && st.lastSync < Date.parse(remoteSettings.wipedAt)) {
      // Auf einem anderen Gerät wurden alle Daten aus dem Konto gelöscht: nichts löschen, nichts
      // erneut hochladen – nur hier abmelden. Die Daten auf diesem Gerät bleiben erhalten.
      st.known = {}; st.base = null; st.lastSync = 0;
      saveState(st);
      await signOut();
      showError('Die App-Daten wurden auf einem anderen Gerät aus dem Konto gelöscht. Du wurdest hier abgemeldet; deine Daten auf diesem Gerät sind noch da.');
      return;
    }
    changed = (await syncList('session', st, () => Store.sessions(), (l) => Store.setSessions(l))) || changed;
    changed = (await syncList('exercise', st, () => Store.exercises(), (l) => Store.setExercises(l))) || changed;
    changed = (await syncSettings(st, remoteSettings && !remoteSettings.wipedAt ? remoteSettings : null)) || changed;
    if (st.recordings !== false) changed = (await syncRecordings(st)) || changed;
    st.lastSync = Date.now();
    saveState(st);
    if (changed) window.dispatchEvent(new CustomEvent('sk-synced'));
  } catch (err) {
    console.error('[sync]', err);
    showError('Synchronisierung fehlgeschlagen: ' + err.message);
  } finally {
    setSyncing(false);
    render();
    if (again) { again = false; schedule(500); }
  }
}

function schedule(ms) {
  if (!session) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

/* ---------- Login / Logout ---------- */
function isLoopback() { return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname); }

function appBaseUrl() {
  return new URL('./', location.href).href; // Ordner der App, z. B. https://…/nora/app/
}

// Sitzung abgelaufen oder widerrufen (z. B. in den Bluesky-Einstellungen)
function onSessionDeleted(sub) {
  if (session && session.did !== sub) return;
  session = null;
  profile = null;
  render();
}

async function getClient() {
  if (client) return client;
  if (isLoopback()) {
    // Lokale Entwicklung: AT Protocol erlaubt „Loopback“-Clients ohne veröffentlichte Metadaten
    const redirect = 'http://127.0.0.1' + (location.port ? ':' + location.port : '') + location.pathname;
    client = await BrowserOAuthClient.load({
      clientId: buildAtprotoLoopbackClientId({ scope: SCOPE, redirect_uris: [redirect] }),
      handleResolver: HANDLE_RESOLVER,
      onSessionDeleted,
    });
  } else {
    client = await BrowserOAuthClient.load({
      clientId: appBaseUrl() + 'client-metadata.json',
      handleResolver: HANDLE_RESOLVER,
      onSessionDeleted,
    });
  }
  return client;
}

async function loadProfile() {
  try {
    const res = await fetch(PUBLIC_API + '/xrpc/app.bsky.actor.getProfile?actor=' + encodeURIComponent(session.did));
    if (res.ok) profile = await res.json();
  } catch (_) { /* Profil ist nur Kosmetik */ }
}

async function signIn(e) {
  e.preventDefault();
  showError('');
  const handle = ui.handle.value.trim().replace(/^@/, '');
  if (!handle) return;
  localStorage.setItem('sk-sync-optin', ui.optIn.checked ? '1' : '0');
  await startLogin(handle, loginReturn);
}

// Auch für „Erneut anmelden“ (z. B. wenn neue Berechtigungen für den Chat fehlen)
async function startLogin(handle, returnTo) {
  if (location.hostname === 'localhost') {
    // Loopback-Login leitet auf 127.0.0.1 zurück – dort muss die App auch gestartet sein
    location.replace(location.href.replace('//localhost', '//127.0.0.1'));
    return;
  }
  ui.loginBtn.disabled = true;
  ui.loginBtn.textContent = 'Weiterleitung …';
  try {
    const c = await getClient();
    await c.signIn(handle, { state: returnTo || location.hash || '' }); // leitet weiter, kommt nicht zurück
  } catch (err) {
    console.error('[login]', err);
    showError(/resolve|not found|Unable/i.test(err.message)
      ? 'Dieses Konto wurde nicht gefunden. Prüfe den Handle (z. B. name.bsky.social).'
      : 'Anmeldung nicht möglich: ' + err.message);
    ui.loginBtn.disabled = false;
    ui.loginBtn.textContent = 'Anmelden';
  }
}

async function signOut() {
  if (!session) return;
  try { await session.signOut(); } catch (_) { /* Token evtl. schon ungültig */ }
  session = null;
  profile = null;
  render();
}

async function wipeRemote() {
  if (!session) return;
  if (!confirm('Alle Daten dieser App aus deinem Bluesky-Konto löschen?\n\n'
    + 'Gelöscht werden Übungseinheiten, Übungsergebnisse, Aufnahmen und Einstellungen. '
    + 'Auf diesem Gerät bleibt alles erhalten, die Synchronisierung wird ausgeschaltet.')) return;
  setSyncing(true);
  setStatus('Lösche Daten aus dem Konto …');
  try {
    let count = 0;
    for (const collection of Object.values(COL)) {
      const records = await listAll(collection);
      await applyWrites(records.map((r) => del(collection, rkeyOf(r.uri))));
      count += records.length;
    }
    // Ein einziger Merker bleibt: andere angemeldete Geräte würden sonst die fehlenden
    // Einträge als „anderswo gelöscht“ deuten und ihre lokalen Daten löschen.
    // Mit dem Merker melden sie sich nur ab und behalten alles.
    await xrpc('com.atproto.repo.putRecord', null, {
      repo: session.did, collection: COL.settings, rkey: 'self',
      record: { $type: COL.settings, wipedAt: new Date().toISOString() },
    });
    const st = loadState();
    st.known = {}; st.base = null; st.lastSync = 0; st.enabled = false;
    saveState(st);
    setSyncing(false);
    render();
    setStatus(count === 1 ? '1 Eintrag aus dem Konto gelöscht. Synchronisierung ist aus.'
      : count + ' Einträge aus dem Konto gelöscht. Synchronisierung ist aus.');
  } catch (err) {
    setSyncing(false);
    showError('Löschen fehlgeschlagen: ' + err.message);
    render();
  }
}

/* ---------- Start ---------- */
async function init() {
  // Nur laden, wenn ein Login läuft oder schon einmal jemand angemeldet war
  const callback = /[#&?](code|error)=/.test(location.hash + location.search) && /state=/.test(location.hash + location.search);
  if (!callback && !loadState().did) { render(); return; }
  try {
    const c = await getClient();
    const result = await c.init();
    if (result) {
      session = result.session;
      if (result.state !== undefined) {
        // Frisch angemeldet: ursprüngliche Ansicht (#uebungen …) wiederherstellen und Dialog zeigen
        history.replaceState(null, '', location.pathname + location.search);
        const view = { '#uebungen': 'exercise', '#fortschritt': 'progress' }[result.state];
        if (view) SK.setView(view);
        accountState();
        // Login kam aus dem Chat → Chat wieder öffnen, sonst den Konto-Dialog zeigen
        if (result.state === '#chat') window.dispatchEvent(new CustomEvent('sk-open-chat'));
        else if (!ui.dialog.open) ui.dialog.showModal();
      }
      await loadProfile();
      render();
      syncNow();
    } else {
      render();
    }
  } catch (err) {
    console.error('[login]', err);
    render();
    if (callback) {
      showError('Anmeldung fehlgeschlagen: ' + err.message);
      ui.dialog.showModal();
    }
  }
}

ui.btn.addEventListener('click', () => openAccount());
ui.dialog.addEventListener('click', (e) => { if (e.target === ui.dialog) ui.dialog.close(); }); // Klick auf den Hintergrund
ui.form.addEventListener('submit', signIn);
ui.syncNow.addEventListener('click', syncNow);
ui.logout.addEventListener('click', signOut);
ui.wipe.addEventListener('click', wipeRemote);
ui.syncToggle.addEventListener('change', () => {
  const st = accountState();
  st.enabled = ui.syncToggle.checked;
  saveState(st);
  render();
  if (st.enabled) schedule(300);
});
ui.recToggle.addEventListener('change', () => {
  const st = accountState();
  st.recordings = ui.recToggle.checked;
  saveState(st);
  if (st.recordings) schedule(300);
});

// Änderungen nach kurzer Pause abgleichen; beim Zurückkehren in die App ebenso
window.addEventListener('sk-store', () => schedule(3000));
window.addEventListener('online', () => schedule(1000));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !session) return;
  const st = loadState();
  if (Date.now() - (st.lastSync || 0) > 5 * 60 * 1000) schedule(500);
});

let loginReturn = null; // wohin nach dem Login zurück (z. B. '#chat')
function openAccount(opts = {}) {
  showError('');
  loginReturn = opts.returnTo || null;
  if (!session) ui.optIn.checked = opts.sync !== false;
  render();
  if (!ui.dialog.open) ui.dialog.showModal();
}

window.Sync = {
  get active() { return !!session && accountState().enabled !== false; },
  get session() { return session; },
  get profile() { return profile; },
  syncNow,
  openAccount,
  relogin: (returnTo) => session && startLogin(session.did, returnTo),
};
init();
