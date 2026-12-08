// Bluesky-Feed auf aktuelles.html – lädt die Beiträge eines Profils über die
// öffentliche Bluesky-API (public.api.bsky.app; kein Login/Key nötig, CORS offen)
// und rendert sie als Karten im Stil der News-Items.
//
// Alle Post-Inhalte werden bewusst mit createElement/textContent aufgebaut
// (niemals innerHTML), damit Beiträge kein HTML oder Skripte einschleusen können.
// Bei einem Fehler (offline, Rate-Limit) bleibt der Bereich mit kurzem Hinweis
// und einem „Erneut versuchen“-Button erhalten. Während des Ladens zeigen
// Platzhalter-Karten (Skeleton) die Form der kommenden Beiträge.
(function () {
  "use strict";

  const ACTOR = "did:plc:z75zujf66f2oypzivxgohnll"; // Profil: @a.sparkle.blue
  const ENDPOINT = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed";
  const PAGE_SIZE = 25; // API liefert max. 100 pro Seite; „Mehr laden“ holt den Rest

  const feedEl = document.getElementById("bskyFeed");
  const statusEl = document.getElementById("bskyStatus");
  const moreWrap = document.getElementById("bskyMoreWrap");
  const moreBtn = document.getElementById("bskyMoreBtn");
  const skeletonEl = document.getElementById("bskySkeleton");
  if (!feedEl || !statusEl || !moreWrap || !moreBtn || !skeletonEl) return;

  let cursor = null; // Paginierungs-Cursor für die nächste Seite
  let loading = false;

  /* ---------- Kleine DOM-Helfer ---------- */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function link(href, text, className) {
    const a = el("a", className, text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  // Nur http(s)-Adressen werden zu echten Links – schützt vor javascript: & Co.
  function safeLink(href, text) {
    if (/^https?:\/\//i.test(href || "")) return link(href, text);
    return el("span", null, text);
  }

  const dateFormatter = new Intl.DateTimeFormat("de-DE", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  function formatDate(iso) {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "" : dateFormatter.format(d);
  }

  function profileUrl(did) {
    return "https://bsky.app/profile/" + did;
  }

  // at://did/Collection/rkey → Web-Adresse auf bsky.app (für Zitate ANDERER Record-Typen)
  function recordUrl(uri) {
    const parts = String(uri || "").split("/");
    const did = parts[2];
    const collection = parts[3];
    const rkey = parts[4];
    if (!did || !collection || !rkey) return null;
    if (collection === "app.bsky.feed.generator") return profileUrl(did) + "/feed/generator/" + rkey;
    if (collection === "app.bsky.graph.list") return profileUrl(did) + "/lists/" + rkey;
    return null;
  }

  function postUrl(post) {
    const rkey = String(post.uri || "").split("/").pop();
    return profileUrl(post.author.did) + "/post/" + rkey;
  }

  /* ---------- Rich-Text: Facets (Links, Mentions, Hashtags) ----------
     Die API liefert Text mit Byte-Offsets (UTF-8), deshalb werden die Segmente
     über TextEncoder/Decoder ausgeschnitten und verlinkt. */
  function renderRichText(text, facets) {
    const frag = document.createDocumentFragment();
    const sorted = (facets || [])
      .slice()
      .sort((a, b) => a.index.byteStart - b.index.byteStart);
    if (!sorted.length) {
      frag.appendChild(document.createTextNode(text || ""));
      return frag;
    }

    const bytes = new TextEncoder().encode(text || "");
    const dec = new TextDecoder();
    const slice = (from, to) => dec.decode(bytes.slice(from, to));

    let pos = 0;
    for (const facet of sorted) {
      if (!facet.index || facet.index.byteStart < pos) continue; // Überlappung: überspringen
      if (facet.index.byteStart > pos) {
        frag.appendChild(document.createTextNode(slice(pos, facet.index.byteStart)));
      }
      const feature = facet.features && facet.features[0];
      let href = null;
      if (feature) {
        if (feature.$type === "app.bsky.richtext.facet#link") href = feature.uri;
        else if (feature.$type === "app.bsky.richtext.facet#mention") href = profileUrl(feature.did);
        else if (feature.$type === "app.bsky.richtext.facet#tag") {
          href = "https://bsky.app/search?sq=" + encodeURIComponent("#" + feature.tag);
        }
      }
      const label = slice(facet.index.byteStart, facet.index.byteEnd);
      frag.appendChild(href ? safeLink(href, label) : document.createTextNode(label));
      pos = facet.index.byteEnd;
    }
    if (pos < bytes.length) frag.appendChild(document.createTextNode(slice(pos)));
    return frag;
  }

  /* ---------- Embeds: Bilder, Link-Vorschau, Video, Zitate ---------- */

  function renderEmbed(embed, url, into) {
    if (!embed) return;

    // Bilder (bei mehreren im Grid)
    if (Array.isArray(embed.images) && embed.images.length) {
      const grid = el("div", "bsky-imgs" + (embed.images.length > 1 ? " multi" : ""));
      for (const img of embed.images) {
        const src = img.fullsize || img.thumb;
        if (!src) continue;
        const image = document.createElement("img");
        image.src = src;
        image.alt = img.alt || "";
        image.loading = "lazy";
        image.decoding = "async";
        grid.appendChild(image);
      }
      if (grid.childNodes.length) into.appendChild(grid);
    }

    // Link-Vorschau – der Thumb ist in der View ein reines URL-String
    if (embed.external && embed.external.uri) {
      const ext = embed.external;
      const card = link(ext.uri, null, "bsky-ext");
      if (typeof ext.thumb === "string" && ext.thumb) {
        const img = document.createElement("img");
        img.src = ext.thumb;
        img.alt = "";
        img.loading = "lazy";
        card.appendChild(img);
      }
      const body = el("div", "bsky-ext-body");
      body.appendChild(el("p", "bsky-ext-title", ext.title || ext.uri));
      if (ext.description) body.appendChild(el("p", "bsky-ext-desc", ext.description));
      card.appendChild(body);
      into.appendChild(card);
    }

    // Video – nur Thumbnail + Link (Wiedergabe würde einen HLS-Player brauchen)
    if (embed.video && embed.thumbnail) {
      const a = link(url, null, "bsky-video");
      const img = document.createElement("img");
      img.src = embed.thumbnail;
      img.alt = embed.alt || "Video-Vorschau";
      img.loading = "lazy";
      a.appendChild(img);
      a.appendChild(el("span", "bsky-video-label", "▶ Video auf Bluesky"));
      into.appendChild(a);
    }

    // recordWithMedia: zuerst Medium, dann das zitierter Post
    if (embed.media) renderEmbed(embed.media, url, into);
    if (embed.record) renderRecord(embed.record, into);
  }

  // Zitate kommen als zwei Formen: {record: <Post-View>} oder direkt ein Record-View
  // (z. B. Feed-Generator mit displayName/description).
  function renderRecord(recordView, into) {
    const inner = recordView.record || recordView;

    if (inner.author && inner.value) {
      // Zitat eines Posts
      const card = el("div", "bsky-quote");
      const head = el("div", "bsky-quote-head");
      if (inner.author.avatar) {
        const av = document.createElement("img");
        av.className = "bsky-quote-avatar";
        av.src = inner.author.avatar;
        av.alt = "";
        av.loading = "lazy";
        head.appendChild(av);
      }
      const name = el("p", "bsky-quote-name");
      name.appendChild(
        link(profileUrl(inner.author.did), inner.author.displayName || "@" + inner.author.handle)
      );
      head.appendChild(name);
      card.appendChild(head);
      if (inner.value.text) {
        const t = el("div", "bsky-quote-text");
        t.appendChild(renderRichText(inner.value.text, inner.value.facets));
        card.appendChild(t);
      }
      const foot = el("p", "bsky-quote-foot");
      const rkey = String(inner.uri || "").split("/").pop();
      foot.appendChild(link(profileUrl(inner.author.did) + "/post/" + rkey, "Auf Bluesky ↗"));
      card.appendChild(foot);
      into.appendChild(card);
      return;
    }

    if (inner.displayName || inner.description) {
      // Anderer Record (Feed-Generator, Liste, …)
      const card = el("div", "bsky-quote");
      const head = el("div", "bsky-quote-head");
      if (inner.avatar) {
        const av = document.createElement("img");
        av.className = "bsky-quote-avatar";
        av.src = inner.avatar;
        av.alt = "";
        av.loading = "lazy";
        head.appendChild(av);
      }
      const url = recordUrl(inner.uri);
      const name = el("p", "bsky-quote-name");
      if (url) name.appendChild(link(url, inner.displayName || inner.uri));
      else name.textContent = inner.displayName || "";
      head.appendChild(name);
      card.appendChild(head);
      if (inner.description) card.appendChild(el("p", "bsky-quote-desc", inner.description));
      into.appendChild(card);
    }
  }

  /* ---------- Post-Karte ---------- */

  function renderPost(item) {
    const post = item && item.post;
    if (!post || !post.author || !post.record) return null;

    const article = el("article", "bsky-post");

    // Repost-Hinweis: Der Post darunter wurde vom Profil-Inhaber geteilt
    if (
      item.reason &&
      item.reason.$type === "app.bsky.feed.defs#reasonRepost" &&
      item.reason.by
    ) {
      article.appendChild(
        el("p", "bsky-repost", "Geteilt von @" + (item.reason.by.handle || item.reason.by.did))
      );
    }

    // Kopf: Avatar, Name, Handle, Datum
    const head = el("header", "bsky-head");
    if (post.author.avatar) {
      const av = document.createElement("img");
      av.className = "bsky-avatar";
      av.src = post.author.avatar;
      av.alt = "";
      av.loading = "lazy";
      head.appendChild(av);
    }
    const id = el("div", "bsky-id");
    const name = el("p", "bsky-name");
    name.appendChild(
      link(profileUrl(post.author.did), post.author.displayName || "@" + post.author.handle)
    );
    if (post.author.displayName) {
      name.appendChild(el("span", "bsky-handle", "@" + post.author.handle));
    }
    id.appendChild(name);
    const dateStr = formatDate(post.record.createdAt);
    if (dateStr) id.appendChild(el("p", "bsky-date", dateStr));
    head.appendChild(id);
    article.appendChild(head);

    // Text mit Facets (Links/Mentions/Hashtags klickbar)
    const url = postUrl(post);
    if (post.record.text) {
      const textEl = el("div", "bsky-text");
      textEl.appendChild(renderRichText(post.record.text, post.record.facets));
      article.appendChild(textEl);
    }

    renderEmbed(post.embed, url, article);

    // Fuß: Permalink auf den Originalpost
    const foot = el("footer", "bsky-foot");
    foot.appendChild(link(url, "Auf Bluesky ↗"));
    article.appendChild(foot);

    return article;
  }

  /* ---------- Ladeanimation: Platzhalter-Karten (Skeleton) ----------
     Zeigen die Form der kommenden Beiträge, damit die Seite beim Laden nicht
     springt. Für Screenreader zählt nur die Statusmeldung (aria-hidden). */
  function skeletonCard(lines) {
    const card = el("div", "bsky-post bsky-skel-card");
    const head = el("div", "bsky-head");
    head.appendChild(el("span", "skel skel-avatar"));
    const id = el("div", "bsky-id skel-id");
    id.appendChild(el("span", "skel skel-line skel-name"));
    id.appendChild(el("span", "skel skel-line skel-date"));
    head.appendChild(id);
    card.appendChild(head);
    for (let i = 0; i < lines; i++) {
      card.appendChild(el("span", "skel skel-line" + (i === lines - 1 ? " skel-short" : "")));
    }
    return card;
  }

  function showSkeleton(count) {
    skeletonEl.replaceChildren();
    for (let i = 0; i < count; i++) {
      const card = skeletonCard(i % 2 ? 2 : 3);
      card.style.animationDelay = i * 90 + "ms";
      skeletonEl.appendChild(card);
    }
    skeletonEl.hidden = false;
  }

  function hideSkeleton() {
    skeletonEl.hidden = true;
    skeletonEl.replaceChildren();
  }

  /* ---------- Laden & Paginierung ---------- */

  async function loadPage() {
    if (loading) return;
    loading = true;
    moreBtn.disabled = true;
    const firstPage = !feedEl.childNodes.length;
    // Status nur für Screenreader – sichtbar ist die Skeleton-Animation
    statusEl.textContent = firstPage ? "Neuigkeiten werden geladen …" : "Weitere Beiträge werden geladen …";
    statusEl.classList.add("sr-only");
    statusEl.hidden = false;
    showSkeleton(firstPage ? 3 : 2);
    moreBtn.classList.add("is-loading");
    moreBtn.textContent = "Wird geladen …";

    try {
      const url = new URL(ENDPOINT);
      url.searchParams.set("actor", ACTOR);
      url.searchParams.set("limit", String(PAGE_SIZE));
      url.searchParams.set("filter", "posts_no_replies"); // eigene Posts, keine Antworten
      if (cursor) url.searchParams.set("cursor", cursor);

      const res = await fetch(url, {
        signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(15000) : undefined,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();

      cursor = data.cursor || null;
      let added = 0;
      hideSkeleton();
      for (const item of data.feed || []) {
        const card = renderPost(item);
        if (card) {
          // Neue Karten nacheinander einblenden (max. ~0,5 s Verzug)
          card.style.animationDelay = Math.min(added, 8) * 60 + "ms";
          feedEl.appendChild(card);
          added++;
        }
      }

      statusEl.hidden = true;
      statusEl.classList.remove("sr-only");
      feedEl.hidden = false;
      moreWrap.hidden = !cursor;
      moreBtn.textContent = "Mehr laden";
      if (!added && !cursor) {
        statusEl.textContent = "Für dieses Profil sind keine Beiträge verfügbar.";
        statusEl.hidden = false;
      }
    } catch (err) {
      hideSkeleton();
      statusEl.classList.remove("sr-only");
      statusEl.textContent =
        "Der Bluesky-Feed konnte gerade nicht geladen werden – bitte später erneut versuchen.";
      statusEl.hidden = false;
      moreWrap.hidden = false;
      moreBtn.textContent = "Erneut versuchen";
    } finally {
      loading = false;
      moreBtn.disabled = false;
      moreBtn.classList.remove("is-loading");
    }
  }

  moreBtn.addEventListener("click", loadPage);
  loadPage();
})();