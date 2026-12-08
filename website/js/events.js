// Termine von atmo.rsvp auf aktuelles.html.
//
// atmo.rsvp speichert Events im AT Protocol als Records vom Typ
// „community.lexicon.calendar.event“ im Konto der Person, die das Event anlegt.
// Zusagen sind Records „community.lexicon.calendar.rsvp“ im Konto der
// zusagenden Person und verweisen auf das Event.
//
// Angezeigt werden:
//   1. eigene Events des Kontos (dieselbe DID wie der Bluesky-Feed)
//   2. Events anderer, zu denen das Konto zugesagt hat („dabei“ / „interessiert“)
// Nur kommende (oder gerade laufende) Termine, der nächste zuerst.
// Vergangene Termine werden nie angezeigt.
//
// Alles wird direkt aus den öffentlichen PDS-Servern gelesen (CORS offen, kein
// Login). Inhalte werden nur per textContent eingefügt, nie als HTML.
(function () {
  "use strict";

  const ACTOR = "did:plc:z75zujf66f2oypzivxgohnll"; // gleiches Konto wie js/bluesky.js
  const EVENT = "community.lexicon.calendar.event";
  const RSVP = "community.lexicon.calendar.rsvp";
  const MAX_UPCOMING = 6;
  const DEFAULT_TZ = "Europe/Berlin";

  const listEl = document.getElementById("eventsList");
  const statusEl = document.getElementById("eventsStatus");
  const moreEl = document.getElementById("eventsMore");
  if (!listEl || !statusEl) return;

  /* ---------- Helfer ---------- */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function extLink(href, text, className) {
    const a = el("a", className, text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  const timeout = () =>
    typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(15000) : undefined;

  async function getJson(url) {
    const res = await fetch(url, { signal: timeout() });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  // DID → PDS-Adresse (mit Cache, da mehrere Events im selben Konto liegen können)
  const pdsCache = new Map();
  function resolvePds(did) {
    if (!pdsCache.has(did)) {
      const docUrl = did.startsWith("did:plc:")
        ? "https://plc.directory/" + did
        : did.startsWith("did:web:")
          ? "https://" + did.slice(8) + "/.well-known/did.json"
          : null;
      pdsCache.set(did, docUrl
        ? getJson(docUrl).then((doc) => {
            const svc = (doc.service || []).find((s) => s.id === "#atproto_pds" || s.id === did + "#atproto_pds");
            if (!svc || !/^https:\/\//.test(svc.serviceEndpoint)) throw new Error("kein PDS");
            return svc.serviceEndpoint.replace(/\/$/, "");
          })
        : Promise.reject(new Error("unbekannte DID")));
    }
    return pdsCache.get(did);
  }

  async function listRecords(did, collection, limit) {
    const pds = await resolvePds(did);
    const url = new URL(pds + "/xrpc/com.atproto.repo.listRecords");
    url.searchParams.set("repo", did);
    url.searchParams.set("collection", collection);
    url.searchParams.set("limit", String(limit || 100));
    return (await getJson(url)).records || [];
  }

  // at://did/collection/rkey → { did, collection, rkey }
  function parseUri(uri) {
    const m = /^at:\/\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(uri || "");
    return m ? { did: m[1], collection: m[2], rkey: m[3] } : null;
  }

  async function getEvent(uri) {
    const p = parseUri(uri);
    if (!p || p.collection !== EVENT) return null;
    const pds = await resolvePds(p.did);
    const url = new URL(pds + "/xrpc/com.atproto.repo.getRecord");
    url.searchParams.set("repo", p.did);
    url.searchParams.set("collection", EVENT);
    url.searchParams.set("rkey", p.rkey);
    return getJson(url);
  }

  const eventUrl = (p) => "https://atmo.rsvp/p/" + p.did + "/e/" + encodeURIComponent(p.rkey);

  /* ---------- Datum & Zeit (in der Zeitzone des Events) ---------- */

  function fmt(date, tz, opts) {
    try {
      return new Intl.DateTimeFormat("de-DE", { timeZone: tz, ...opts }).format(date);
    } catch (_) {
      return new Intl.DateTimeFormat("de-DE", { timeZone: DEFAULT_TZ, ...opts }).format(date);
    }
  }

  function timeRange(start, end, tz) {
    const day = fmt(start, tz, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const t = (d) => fmt(d, tz, { hour: "2-digit", minute: "2-digit" });
    if (!end) return day + " · " + t(start) + " Uhr";
    const sameDay = fmt(start, tz, { dateStyle: "short" }) === fmt(end, tz, { dateStyle: "short" });
    if (sameDay) return day + " · " + t(start) + " – " + t(end) + " Uhr";
    return day + ", " + t(start) + " Uhr – " +
      fmt(end, tz, { weekday: "short", day: "numeric", month: "short" }) + ", " + t(end) + " Uhr";
  }

  const MODE = {
    inperson: "Vor Ort",
    virtual: "Online",
    hybrid: "Vor Ort & online",
  };
  const STATUS = {
    cancelled: "Abgesagt",
    postponed: "Verschoben",
    rescheduled: "Neuer Termin",
    planned: "In Planung",
  };
  const suffix = (token) => String(token || "").split("#").pop();

  // Orte: Adresse, Geo-Punkt oder Link (Lexikon community.lexicon.location.*)
  function placeText(locations) {
    for (const loc of locations || []) {
      const parts = [loc.name, loc.street, [loc.postalCode, loc.locality].filter(Boolean).join(" ")]
        .filter(Boolean);
      if (parts.length) return parts.join(", ");
    }
    return "";
  }
  function onlineLink(locations, uris) {
    const loc = (locations || []).find((l) => /uri$/i.test(l.$type || "") && /^https:\/\//.test(l.uri || ""));
    if (loc) return { href: loc.uri, text: loc.name || "Online-Link" };
    const u = (uris || []).find((x) => /^https?:\/\//i.test(x.uri || ""));
    return u ? { href: u.uri, text: u.name || "Mehr Infos" } : null;
  }

  function thumbnail(did, pds, media) {
    const m = (media || []).find((x) => x.role === "thumbnail") || (media || [])[0];
    const cid = m && m.content && m.content.ref && m.content.ref.$link;
    if (!cid || !/^[a-z0-9]+$/i.test(cid)) return null;
    const img = el("img", "event-thumb");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    // Verkleinerte Fassung über das Bluesky-CDN; falls es das Bild nicht kennt: direkt vom PDS
    img.src = "https://cdn.bsky.app/img/feed_thumbnail/plain/" + did + "/" + cid + "@jpeg";
    img.addEventListener("error", function once() {
      img.removeEventListener("error", once);
      img.src = pds + "/xrpc/com.atproto.sync.getBlob?did=" + encodeURIComponent(did) + "&cid=" + cid;
    }, { once: true });
    return img;
  }

  /* ---------- Karte ---------- */

  function renderEvent(ev) {
    const v = ev.value;
    const tz = v.timezone || DEFAULT_TZ;
    const start = new Date(v.startsAt);
    const end = v.endsAt ? new Date(v.endsAt) : null;
    const status = suffix(v.status);

    const card = el("article", "event-card" +
      (status === "cancelled" ? " is-cancelled" : ""));

    // Kalenderblatt
    const cal = el("div", "event-cal");
    cal.setAttribute("aria-hidden", "true");
    cal.appendChild(el("span", "event-cal-month", fmt(start, tz, { month: "short" }).replace(".", "")));
    cal.appendChild(el("span", "event-cal-day", fmt(start, tz, { day: "numeric" })));
    card.appendChild(cal);

    const body = el("div", "event-body");
    const tags = el("p", "event-tags");
    if (STATUS[status]) tags.appendChild(el("span", "event-tag event-tag-status", STATUS[status]));
    if (ev.rsvp === "going") tags.appendChild(el("span", "event-tag", "Ich bin dabei"));
    if (ev.rsvp === "interested") tags.appendChild(el("span", "event-tag", "Interessiert"));
    if (MODE[suffix(v.mode)]) tags.appendChild(el("span", "event-tag event-tag-soft", MODE[suffix(v.mode)]));
    if (tags.childNodes.length) body.appendChild(tags);

    const title = el("h3", "event-title");
    title.appendChild(extLink(eventUrl(ev.ref), v.name || "Termin"));
    body.appendChild(title);

    const when = el("p", "event-when");
    const time = el("time", null, timeRange(start, end, tz));
    time.dateTime = v.startsAt;
    when.appendChild(time);
    body.appendChild(when);

    const place = placeText(v.locations);
    if (place) body.appendChild(el("p", "event-where", place));

    if (v.description) body.appendChild(el("p", "event-desc", v.description));

    const foot = el("p", "event-foot");
    foot.appendChild(extLink(eventUrl(ev.ref), "Auf atmo.rsvp ansehen →"));
    const online = onlineLink(v.locations, v.uris);
    if (online) {
      foot.appendChild(document.createTextNode(" · "));
      foot.appendChild(extLink(online.href, online.text));
    }
    body.appendChild(foot);
    card.appendChild(body);

    const img = thumbnail(ev.ref.did, ev.pds, v.media);
    if (img) card.appendChild(img);
    return card;
  }

  function skeleton() {
    listEl.replaceChildren();
    for (let i = 0; i < 2; i++) {
      const card = el("div", "event-card event-skel");
      card.setAttribute("aria-hidden", "true");
      card.appendChild(el("span", "skel event-cal"));
      const body = el("div", "event-body");
      ["skel-name", "", "skel-short"].forEach((c) => body.appendChild(el("span", "skel skel-line " + c)));
      card.appendChild(body);
      card.style.animationDelay = i * 90 + "ms";
      listEl.appendChild(card);
    }
    listEl.hidden = false;
  }

  /* ---------- Laden ---------- */

  async function load() {
    statusEl.textContent = "Termine werden geladen …";
    statusEl.classList.add("sr-only");
    statusEl.hidden = false;
    if (moreEl) moreEl.hidden = true;
    skeleton();

    try {
      // Eigene Events und Zusagen parallel holen
      const [own, rsvps] = await Promise.all([
        listRecords(ACTOR, EVENT).catch(() => []),
        listRecords(ACTOR, RSVP),
      ]);
      const events = new Map(); // at-uri → Event
      const pds = await resolvePds(ACTOR);
      for (const r of own) events.set(r.uri, { ...r, pds, ref: parseUri(r.uri), rsvp: null });

      // Neueste Zusage je Event zählt; „notgoing“ blendet es aus
      const latest = new Map();
      for (const r of rsvps) {
        const uri = r.value && r.value.subject && r.value.subject.uri;
        if (!uri || events.has(uri)) continue;
        const prev = latest.get(uri);
        if (!prev || String(r.value.createdAt) > String(prev.value.createdAt)) latest.set(uri, r);
      }
      await Promise.all([...latest].map(async ([uri, r]) => {
        const state = suffix(r.value.status);
        if (state !== "going" && state !== "interested") return;
        try {
          const rec = await getEvent(uri);
          if (!rec || !rec.value) return;
          const ref = parseUri(uri);
          events.set(uri, { ...rec, pds: await resolvePds(ref.did), ref, rsvp: state });
        } catch (_) { /* gelöschtes oder unerreichbares Event: überspringen */ }
      }));

      const now = Date.now();
      const all = [...events.values()].filter((e) => e.value && !isNaN(Date.parse(e.value.startsAt)));
      const isPast = (e) => Date.parse(e.value.endsAt || e.value.startsAt) < now;
      const upcoming = all.filter((e) => !isPast(e))
        .sort((a, b) => Date.parse(a.value.startsAt) - Date.parse(b.value.startsAt));

      listEl.replaceChildren();
      const shown = upcoming.slice(0, MAX_UPCOMING);
      shown.forEach((e, i) => {
        const card = renderEvent(e);
        card.style.animationDelay = Math.min(i, 6) * 70 + "ms";
        listEl.appendChild(card);
      });

      statusEl.classList.remove("sr-only");
      if (!upcoming.length) {
        statusEl.textContent = "Gerade sind keine Termine geplant.";
        statusEl.hidden = false;
        listEl.before(statusEl);
      } else {
        statusEl.hidden = true;
      }
      listEl.hidden = !shown.length;
      if (moreEl) moreEl.hidden = false;
    } catch (err) {
      listEl.replaceChildren();
      listEl.hidden = true;
      statusEl.classList.remove("sr-only");
      statusEl.replaceChildren(
        document.createTextNode("Die Termine konnten gerade nicht geladen werden. "));
      const retry = el("button", "link-btn", "Erneut versuchen");
      retry.type = "button";
      retry.addEventListener("click", load);
      statusEl.appendChild(retry);
      statusEl.hidden = false;
      if (moreEl) moreEl.hidden = false;
    }
  }

  if (moreEl) {
    const a = moreEl.querySelector("a");
    if (a) a.href = "https://atmo.rsvp/p/" + ACTOR;
  }
  load();
})();
