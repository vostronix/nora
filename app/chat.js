/* Chat mit Nora über Bluesky-Direktnachrichten (chat.bsky.convo.*).
 *
 * Nutzt die Anmeldung aus sync.js (window.Sync). Anfragen laufen über den eigenen
 * Konto-Server (PDS), der sie an den Bluesky-Chatdienst weiterreicht
 * (Header „atproto-proxy“). Direktnachrichten sind nicht öffentlich, aber auch
 * nicht Ende-zu-Ende-verschlüsselt.
 *
 * Inhalte werden nur per textContent eingefügt (kein innerHTML). */

// Vorerst ein Testkonto: @handpan.school – später durch Noras DID ersetzen.
const NORA_DID = 'did:plc:h7o2lcsgsfu2erkefsebetud';
const NORA_FALLBACK_MAIL = 'info@noraklar.de';
const PROXY = 'did:web:api.bsky.chat#bsky_chat';
const PUBLIC_API = 'https://public.api.bsky.app';
const POLL_OPEN_MS = 4000;     // solange der Chat offen ist
const POLL_BADGE_MS = 90000;   // ungelesene Nachrichten im Hintergrund
const CONVO_KEY = 'sk-chat-convo';

const $ = (id) => document.getElementById(id);
const ui = {
  fab: $('chatFab'), badge: $('chatBadge'),
  dialog: $('chatDialog'),
  avatar: $('chatAvatar'), name: $('chatName'), handle: $('chatHandle'),
  out: $('chatLoggedOut'), loginBtn: $('chatLoginBtn'),
  scope: $('chatScopeMissing'), reloginBtn: $('chatReloginBtn'),
  main: $('chatMain'), list: $('chatList'), empty: $('chatEmpty'),
  form: $('chatForm'), input: $('chatInput'), send: $('chatSendBtn'),
  notice: $('chatNotice'),
};

let convoId = null;
let messages = new Map(); // id → message view
let pollTimer = 0;
let badgeTimer = 0;
let noraProfile = null;

/* ---------- Hilfen ---------- */
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function notice(text, withMail) {
  ui.notice.replaceChildren();
  if (!text) { ui.notice.hidden = true; return; }
  ui.notice.appendChild(document.createTextNode(text));
  if (withMail) {
    ui.notice.appendChild(document.createTextNode(' Du erreichst Nora auch per E-Mail: '));
    const a = el('a', null, NORA_FALLBACK_MAIL);
    a.href = 'mailto:' + NORA_FALLBACK_MAIL;
    ui.notice.appendChild(a);
  }
  ui.notice.hidden = false;
}

async function chat(method, params, body) {
  const session = window.Sync && Sync.session;
  if (!session) throw Object.assign(new Error('Nicht angemeldet'), { status: 401 });
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    for (const item of [].concat(v)) qs.append(k, item);
  }
  const init = { headers: { 'atproto-proxy': PROXY } };
  if (body !== undefined) {
    init.method = 'POST';
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await session.fetchHandler('/xrpc/chat.bsky.convo.' + method + (qs.size ? '?' + qs : ''), init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || 'HTTP ' + res.status);
    err.status = res.status;
    err.code = data.error;
    throw err;
  }
  return data;
}

// Verständliche Meldung für typische Fehler des Chatdienstes
function explain(err) {
  const m = (err.message || '') + ' ' + (err.code || '');
  if (/disabled incoming|not accept|recipient.*(disabled|block)|cannot message|blocked/i.test(m)) {
    return { text: 'Nora nimmt über Bluesky gerade keine Nachrichten von dir an (Chat-Einstellung ihres Kontos).', mail: true };
  }
  if (/scope|insufficient|InvalidToken|forbidden/i.test(m) || err.status === 403) {
    return { scope: true };
  }
  if (err.status === 401) return { text: 'Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an.' };
  if (!navigator.onLine) return { text: 'Du bist offline. Nachrichten werden geladen, sobald du wieder online bist.' };
  return { text: 'Der Chat ist gerade nicht erreichbar (' + err.message + ').', mail: true };
}

function handleError(err) {
  console.error('[chat]', err);
  const e = explain(err);
  if (e.scope) { show('scope'); return; }
  notice(e.text, e.mail);
}

/* ---------- Ansicht ---------- */
function show(which) {
  ui.out.hidden = which !== 'out';
  ui.scope.hidden = which !== 'scope';
  ui.main.hidden = which !== 'main';
}

function fmtTime(iso) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString('de-DE', today
    ? { hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderMessages() {
  const me = Sync.session && Sync.session.did;
  const sorted = [...messages.values()].sort((a, b) => (a.sentAt < b.sentAt ? -1 : 1));
  const atBottom = ui.list.scrollHeight - ui.list.scrollTop - ui.list.clientHeight < 60;
  ui.list.replaceChildren();
  for (const m of sorted) {
    const mine = m.sender && m.sender.did === me;
    const row = el('div', 'chat-msg' + (mine ? ' mine' : '') + (m.pending ? ' pending' : '') + (m.failed ? ' failed' : ''));
    const deleted = m.$type && m.$type.endsWith('#deletedMessageView');
    row.appendChild(el('p', 'chat-bubble', deleted ? 'Nachricht gelöscht' : m.text));
    row.appendChild(el('span', 'chat-time', m.failed ? 'Nicht gesendet' + (m.error ? ' – ' + m.error : '') : m.pending ? 'Wird gesendet …' : fmtTime(m.sentAt)));
    ui.list.appendChild(row);
  }
  ui.empty.hidden = sorted.length > 0;
  if (atBottom || sorted.some((m) => m.pending)) ui.list.scrollTop = ui.list.scrollHeight;
}

function setBadge(n) {
  ui.badge.textContent = n > 9 ? '9+' : String(n);
  ui.badge.hidden = !n;
  ui.fab.setAttribute('aria-label', n ? 'Nora schreiben – ' + n + ' ungelesene Nachricht' + (n === 1 ? '' : 'en') : 'Nora schreiben');
}

async function loadNoraProfile() {
  if (noraProfile) return;
  try {
    const res = await fetch(PUBLIC_API + '/xrpc/app.bsky.actor.getProfile?actor=' + encodeURIComponent(NORA_DID));
    if (!res.ok) return;
    noraProfile = await res.json();
    ui.name.textContent = noraProfile.displayName || '@' + noraProfile.handle;
    ui.handle.textContent = '@' + noraProfile.handle + ' · über Bluesky';
    if (noraProfile.avatar) { ui.avatar.src = noraProfile.avatar; ui.avatar.hidden = false; }
  } catch (_) { /* Kopfzeile bleibt beim Standardtext */ }
}

/* ---------- Chat-Ablauf ---------- */
async function hasChatScope() {
  try {
    const info = await Sync.session.getTokenInfo('auto');
    return /chat\.bsky\.convo\.sendMessage/.test(decodeURIComponent(info.scope || ''));
  } catch (_) {
    return true; // im Zweifel versuchen – der Dienst meldet sich sonst selbst
  }
}

async function ensureConvo() {
  if (convoId) return convoId;
  const data = await chat('getConvoForMembers', { members: [NORA_DID] });
  convoId = data.convo.id;
  localStorage.setItem(CONVO_KEY, JSON.stringify({ did: Sync.session.did, convoId }));
  return convoId;
}

async function fetchMessages() {
  const data = await chat('getMessages', { convoId, limit: '50' });
  let added = false;
  for (const m of data.messages || []) {
    if (!messages.has(m.id)) added = true;
    messages.set(m.id, m);
  }
  if (added) renderMessages();
  return added;
}

async function markRead() {
  try { await chat('updateRead', undefined, { convoId }); } catch (_) { /* nicht kritisch */ }
  setBadge(0);
}

async function openChat() {
  notice('');
  loadNoraProfile();
  if (!ui.dialog.open) ui.dialog.showModal();
  if (!window.Sync || !Sync.session) { show('out'); return; }
  if (!(await hasChatScope())) { show('scope'); return; }
  show('main');
  try {
    await ensureConvo();
    await fetchMessages();
    renderMessages();
    ui.list.scrollTop = ui.list.scrollHeight;
    markRead();
    startPolling();
    ui.input.focus();
  } catch (err) {
    handleError(err);
  }
}

function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (!ui.dialog.open || document.hidden || !convoId) return;
    try {
      if (await fetchMessages()) markRead();
    } catch (_) { /* nächster Versuch beim nächsten Intervall */ }
  }, POLL_OPEN_MS);
}

async function send(e) {
  e.preventDefault();
  const text = ui.input.value.trim();
  if (!text) return;
  notice('');
  const tempId = 'tmp-' + Date.now();
  messages.set(tempId, { id: tempId, text, sentAt: new Date().toISOString(), sender: { did: Sync.session.did }, pending: true });
  ui.input.value = '';
  autosize();
  renderMessages();
  ui.send.disabled = true;
  try {
    await ensureConvo();
    const sent = await chat('sendMessage', undefined, { convoId, message: { text } });
    messages.delete(tempId);
    messages.set(sent.id, sent);
  } catch (err) {
    const m = messages.get(tempId);
    m.pending = false;
    m.failed = true;
    m.error = err.message || ('HTTP ' + (err.status || '?')); // technischer Grund, hilft bei der Fehlersuche
    if (!ui.input.value) ui.input.value = text; // Text nicht verlieren
    handleError(err);
  } finally {
    ui.send.disabled = false;
    renderMessages();
  }
}

// Hintergrund: ungelesene Nachrichten am Knopf zeigen (nur wenn schon einmal gechattet)
async function refreshBadge() {
  if (!window.Sync || !Sync.session || ui.dialog.open || document.hidden) return;
  try {
    const saved = JSON.parse(localStorage.getItem(CONVO_KEY) || 'null');
    if (!saved || saved.did !== Sync.session.did) return;
    convoId = convoId || saved.convoId;
    const data = await chat('getConvo', { convoId });
    setBadge(data.convo.unreadCount || 0);
  } catch (_) { /* Badge ist nur ein Hinweis */ }
}

function onAuth(e) {
  const did = e.detail && e.detail.did;
  convoId = null;
  messages = new Map();
  ui.list.replaceChildren();
  setBadge(0);
  clearInterval(badgeTimer);
  if (did) {
    refreshBadge();
    badgeTimer = setInterval(refreshBadge, POLL_BADGE_MS);
  }
  if (ui.dialog.open) openChat();
}

// Eingabefeld wächst mit dem Text (bis zu einer Höhe)
function autosize() {
  ui.input.style.height = 'auto';
  ui.input.style.height = Math.min(ui.input.scrollHeight, 160) + 'px';
}

/* ---------- Ereignisse ---------- */
ui.fab.addEventListener('click', openChat);
ui.dialog.addEventListener('close', () => clearInterval(pollTimer));
ui.dialog.addEventListener('click', (e) => { if (e.target === ui.dialog) ui.dialog.close(); });
ui.loginBtn.addEventListener('click', () => {
  ui.dialog.close();
  // Nur für den Chat anmelden: Synchronisierung standardmäßig aus
  Sync.openAccount({ sync: false, returnTo: '#chat' });
});
ui.reloginBtn.addEventListener('click', () => Sync.relogin('#chat'));
ui.form.addEventListener('submit', send);
ui.input.addEventListener('input', autosize);
ui.input.addEventListener('keydown', (e) => {
  // Enter sendet, Umschalt+Enter macht eine neue Zeile (nicht auf Touch-Geräten)
  if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) {
    e.preventDefault();
    ui.form.requestSubmit();
  }
});
window.addEventListener('sk-auth', onAuth);
window.addEventListener('sk-open-chat', openChat);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshBadge(); });
