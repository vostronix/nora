// stimmKlar* – Site-Skript: Theme-Toggle, Mobile-Nav, Header-Scroll, Scroll-Reveal & Stagger,
// scroll-gebundene Karten, Bild-Vorhang, Sprechblasen-Ping
(function () {
  const root = document.documentElement;

  /* ---------- Light/Dark-Theme ----------
     Das Initial-Theme kommt immer vom System/Browser (prefers-color-scheme) und
     wird in js/theme.js vor dem Body-Paint gesetzt; ?theme=light|dark hat Vorrang.
     Eine explizite Wahl bleibt über Seiten hinweg erhalten, indem sie als ?theme=
     in allen internen Links mitgeführt wird – ohne localStorage (wirkt auch bei
     direkt geöffneten HTML-Dateien, deren file://-Seiten kein gemeinsames Storage teilen). */
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  const sysTheme = () => (mql.matches ? "dark" : "light");

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  const applyTheme = () => {
    const dark = root.getAttribute("data-theme") === "dark";
    if (metaTheme) metaTheme.setAttribute("content", dark ? "#1C0E17" : "#EB52AD");
  };

  // Explizite Wahl (?theme=...): interne Links synchronisieren, damit die nächste Seite sie trägt.
  const qsTheme = new URLSearchParams(location.search).get("theme");
  let explicit = ["light", "dark"].includes(qsTheme);
  if (explicit) syncLinks(root.getAttribute("data-theme"));

  // Solange keine explizite Wahl vorliegt, System-/Browser-Änderungen live folgen.
  mql.addEventListener("change", (e) => {
    if (explicit) return;
    root.setAttribute("data-theme", e.matches ? "dark" : "light");
    applyTheme();
  });
  applyTheme();

  /* ---------- Leichtes haptisches Feedback auf Touch-Geräten ----------
     Kurzes Tippen bei Buttons, Menü- und Navigationslinks (Android-Browser;
     Safari auf dem iPhone kennt die Vibration API nicht). Das Menü-Symbol
     bekommt einen etwas kräftigeren Impuls. */
  const coarsePointer = window.matchMedia("(pointer: coarse)");
  if (typeof navigator.vibrate === "function") {
    const TAP = "button, a.btn, [role='button'], summary, .brand, .main-nav a, .site-footer nav a, .copyright a";
    document.addEventListener("click", (event) => {
      if (!coarsePointer.matches || !(event.target instanceof Element)) return;
      const hit = event.target.closest(TAP);
      if (!hit || hit.matches(":disabled, [aria-disabled='true']")) return;
      navigator.vibrate(hit.id === "navToggle" ? 18 : 10);
    });
  }

  /* ---------- Markdown-Inhalte laden ----------
     Texte liegen als Markdown in content/*.md und werden in Elemente mit
     data-markdown="content/datei.md" geladen. Unterstützt wird bewusst nur ein
     kleiner, sicherer Teil von Markdown (alles wird zuerst HTML-escaped):
       # / ## / ### Überschriften   - oder * Listen   1. nummerierte Listen
       > Zitat   --- Trennlinie   **fett**   *kursiv*   [Text](Adresse)
       Zeilenumbruch: Zeile mit zwei Leerzeichen oder Backslash beenden
     Mit data-markdown-sections="news" wird jeder ##-Abschnitt eine eigene
     News-Karte (aktuelles.html), mit "start" baut content/start.md die
     ganze Startseite (siehe renderStart). Ein Sternchen direkt hinter einem Wort
     (trans*, stimmKlar*) bleibt ein Sternchen. */
  const escapeHtml = (text) =>
    text.replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[char]);

  // Nur sichere Link-Ziele: http(s), mailto, tel, interne Seiten/Anker/Dateien
  const safeHref = (href) =>
    /^(https?:\/\/|mailto:|tel:|#)/i.test(href) || /^[\w./-]+(\.html|\.pdf|\.webp|\.png|\.jpg|\.docx)?(#[\w-]*)?$/i.test(href)
      ? href : null;

  function inlineMd(text) {
    let out = escapeHtml(text);
    // ![Beschreibung](assets/bild.webp) – nur Bilder von hier oder per https
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => {
      const ok = safeHref(src.replace(/&amp;/g, "&"));
      return ok && !/^(mailto|tel|#)/i.test(ok)
        ? `<img src="${escapeHtml(ok)}" alt="${alt}" loading="lazy" decoding="async">` : "";
    });
    // (Bilder sind oben schon ersetzt; kein Lookbehind – ältere Safari-Versionen kennen ihn nicht)
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
      const ok = safeHref(href.replace(/&amp;/g, "&"));
      if (!ok) return label;
      const ext = /^https?:/i.test(ok) ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a href="${escapeHtml(ok)}"${ext}>${label}</a>`;
    });
    // **fett** – darf auf ein Sternchen enden („**stimmKlar***“)
    out = out.replace(/\*\*(?=\S)(.*?\S\**)\*\*(?!\*)/g, "<strong>$1</strong>");
    // *kursiv* – nur, wenn das Sternchen nicht direkt an einem Wort klebt (trans*, inter*)
    out = out.replace(/(^|[\s(„"'>–-])\*(?=[^\s*])(.*?[^\s*])\*(?![\p{L}\p{N}*])/gu, "$1<em>$2</em>");
    // Harte Zeilenumbrüche: zwei Leerzeichen oder Backslash am Zeilenende
    out = out.replace(/( {2,}|\\)\n/g, "<br>\n");
    return out;
  }

  function renderMarkdown(markdown) {
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    const html = [];
    let para = [];
    let list = null; // { tag, items: [] }
    let quote = [];

    const flushPara = () => {
      if (para.length) html.push(`<p>${inlineMd(para.join("\n"))}</p>`);
      para = [];
    };
    const flushList = () => {
      if (list) html.push(`<${list.tag}>${list.items.map((i) => `<li>${inlineMd(i)}</li>`).join("")}</${list.tag}>`);
      list = null;
    };
    const flushQuote = () => {
      if (quote.length) html.push(`<blockquote>${renderMarkdown(quote.join("\n"))}</blockquote>`);
      quote = [];
    };
    const flushAll = () => { flushPara(); flushList(); flushQuote(); };

    for (const raw of lines) {
      const line = raw.replace(/\s+$/, (ws) => (ws.length >= 2 ? "  " : ""));
      let m;
      if (/^\s*>/.test(line)) { flushPara(); flushList(); quote.push(line.replace(/^\s*> ?/, "")); continue; }
      flushQuote();
      if (!line.trim()) { flushPara(); flushList(); continue; }
      if ((m = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line))) {
        flushAll();
        const level = m[1].length;
        html.push(`<h${level}>${inlineMd(m[2])}</h${level}>`);
      } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        flushAll();
        html.push("<hr>");
      } else if ((m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
        flushPara();
        const tag = /\d/.test(m[1]) ? "ol" : "ul";
        if (list && list.tag !== tag) flushList();
        if (!list) list = { tag, items: [] };
        list.items.push(m[2]);
      } else if (list && /^\s{2,}\S/.test(raw)) {
        list.items[list.items.length - 1] += "\n" + line.trim(); // eingerückte Fortsetzung
      } else {
        flushList();
        para.push(line.replace(/^\s+/, ""));
      }
    }
    flushAll();
    return html.join("\n");
  }

  // ##-Abschnitte als News-Karten: Überschrift wird zum kleinen Titel der Karte
  function renderNewsSections(markdown) {
    const parts = markdown.split(/^(?=##\s)/m).map((p) => p.trim()).filter(Boolean);
    return parts.map((part) => {
      const m = /^##\s+(.+)\n?([\s\S]*)$/.exec(part);
      if (!m) return `<article class="news-item">${renderMarkdown(part)}</article>`;
      return `<article class="news-item"><h2 class="news-date">${inlineMd(m[1].trim())}</h2>${renderMarkdown(m[2])}</article>`;
    }).join("\n");
  }

  const fragment = (html) => {
    const t = document.createElement("template");
    t.innerHTML = html;
    return t.content;
  };
  const slug = (text) => text.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  /* Startseite aus content/start.md:
       Text vor dem ersten „##“ = Hero: erster Absatz = kleine Zeile oben,
       „# …“ = große Überschrift, weitere Absätze = Einleitung, Liste = Pillen.
       Jeder „## Abschnitt“ = eigener Bereich. Mit „### Karten“ darin werden
       Karten (Icons der Reihe nach), ohne „###“ ein Kasten.
     Bild, Sprechblase und Buttons bleiben aus dem HTML erhalten. */
  function renderStart(markdown, main) {
    const [heroMd, ...sectionMds] = markdown.split(/^(?=##\s)/m);
    const heroText = main.querySelector(".hero-text");
    const actions = heroText && heroText.querySelector(".hero-actions");
    const pillIcons = heroText ? [...heroText.querySelectorAll(".pill svg")] : [];
    const cardIcons = [...main.querySelectorAll(".card-icon")];

    if (heroText && heroMd.trim()) {
      const out = [];
      let seenH1 = false;
      for (const node of [...fragment(renderMarkdown(heroMd)).children]) {
        if (node.tagName === "H1") { seenH1 = true; out.push(node); continue; }
        if (node.tagName === "P") { node.className = seenH1 ? "lead" : "eyebrow"; out.push(node); continue; }
        if (node.tagName === "UL") {
          const row = document.createElement("div");
          row.className = "pill-row";
          [...node.children].forEach((li, i) => {
            const pill = document.createElement("span");
            pill.className = "pill";
            if (pillIcons.length) pill.appendChild(pillIcons[i % pillIcons.length].cloneNode(true));
            pill.append(...li.childNodes);
            row.appendChild(pill);
          });
          out.push(row);
          continue;
        }
        out.push(node);
      }
      heroText.replaceChildren(...out, ...(actions ? [actions] : []));
    }

    if (!sectionMds.length) return;
    main.querySelectorAll(":scope > section:not(.hero)").forEach((s) => s.remove());
    sectionMds.forEach((part, i) => {
      const m = /^##\s+(.+)\n?([\s\S]*)$/.exec(part.trim());
      if (!m) return;
      const [intro, ...cards] = m[2].split(/^(?=###\s)/m);
      const section = document.createElement("section");
      section.className = "section reveal" + (i % 2 ? " section-muted" : "");
      section.id = slug(m[1]);
      const box = document.createElement("div");
      box.className = "container";
      box.innerHTML = `<h2>${inlineMd(m[1].trim())}</h2>`;
      const content = fragment(renderMarkdown(intro));
      // Absatz nur aus Links = Buttons (erster hervorgehoben)
      content.querySelectorAll("p").forEach((p) => {
        const links = [...p.querySelectorAll(":scope > a")];
        const rest = [...p.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
        if (!links.length || p.children.length !== links.length || rest.replace(/[\s·|]/g, "")) return;
        const row = document.createElement("div");
        row.className = "hero-actions";
        links.forEach((a, k) => { a.className = "btn " + (k ? "btn-ghost" : "btn-action"); a.removeAttribute("target"); a.removeAttribute("rel"); row.appendChild(a); });
        p.replaceWith(row);
      });
      const img = !cards.length && content.querySelector("img");
      if (img) {
        // Bereich mit Bild: Text links, Bild (im Handy-Rahmen) rechts
        const imgPara = img.closest("p");
        const figure = document.createElement("figure");
        figure.className = "feature-media";
        figure.appendChild(img);
        img.loading = "lazy";
        if (imgPara && !imgPara.textContent.trim() && imgPara.children.length === 0) imgPara.remove();
        const text = document.createElement("div");
        text.className = "feature-text";
        text.appendChild(box.querySelector("h2"));
        text.append(content);
        const feature = document.createElement("div");
        feature.className = "feature";
        feature.append(text, figure);
        box.appendChild(feature);
      } else if (cards.length) {
        if (intro.trim()) box.appendChild(Object.assign(document.createElement("div"), { className: "lead" })).append(content);
        const grid = document.createElement("div");
        grid.className = "card-grid stagger";
        cards.forEach((c, k) => {
          const cm = /^###\s+(.+)\n?([\s\S]*)$/.exec(c.trim());
          if (!cm) return;
          const card = document.createElement("article");
          card.className = "card";
          if (cardIcons.length) card.appendChild(cardIcons[k % cardIcons.length].cloneNode(true));
          card.append(fragment(`<h3>${inlineMd(cm[1].trim())}</h3>${renderMarkdown(cm[2])}`));
          grid.appendChild(card);
        });
        box.appendChild(grid);
      } else {
        const card = document.createElement("div");
        card.className = "card";
        card.append(content);
        box.appendChild(card);
      }
      section.appendChild(box);
      main.appendChild(section);
    });
  }

  // Laden aller Markdown-Bereiche. Bis sie da sind, blendet CSS sie aus
  // (html.md-pending, gesetzt in js/theme.js) – höchstens 1,5 s lang.
  let motionStarted = false;
  const markReady = (el) => el.setAttribute("data-markdown-ready", "");
  const mdJobs = [...document.querySelectorAll("[data-markdown]")].map(async (element) => {
    const path = element.getAttribute("data-markdown");
    const hasFallback = element.children.length > 0; // statischer Inhalt bleibt bei Fehlern stehen
    try {
      // no-cache: nach dem Bearbeiten einer .md-Datei immer die aktuelle Fassung holen
      const response = await fetch(new URL(path, document.baseURI), { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const markdown = await response.text();
      const mode = element.getAttribute("data-markdown-sections");
      if (mode === "start") renderStart(markdown, element);
      else element.innerHTML = mode === "news" ? renderNewsSections(markdown) : renderMarkdown(markdown);
      if (explicit) syncLinks(root.getAttribute("data-theme"));
      // Kam der Inhalt erst nach dem Start der Animationen: sofort sichtbar machen
      if (motionStarted) {
        element.querySelectorAll(".reveal, .stagger > *").forEach((el) => el.classList.add("revealed", "done"));
      }
    } catch (error) {
      console.error(`Markdown-Inhalt konnte nicht geladen werden (${path}).`, error);
      const msg = location.protocol === "file:"
        ? `Hinweis zum Bearbeiten: ${path} konnte nicht geladen werden, weil die Seite direkt als Datei geöffnet wurde. ` +
          "Chrome und Edge erlauben das nicht – bitte über einen lokalen Server öffnen " +
          "(„python3 -m http.server“ im Ordner website) oder Firefox nutzen."
        : "Dieser Inhalt konnte nicht geladen werden.";
      if (!hasFallback) element.textContent = msg;
      else if (location.protocol === "file:") {
        const note = document.createElement("p");
        note.className = "md-hint";
        note.textContent = msg;
        element.prepend(note);
      }
    } finally {
      markReady(element);
    }
  });
  const mdReady = Promise.race([
    Promise.allSettled(mdJobs),
    new Promise((r) => setTimeout(r, 1500)),
  ]).then(() => {
    document.querySelectorAll("[data-markdown]").forEach(markReady);
    document.documentElement.classList.remove("md-pending");
  });

  // Interne Seiten-Links umschreiben, damit die aktuelle Wahl nach der Navigation
  // erhalten bleibt. Nur relevant, wenn sie von der aktuellen Systemeinstellung abweicht,
  // ansonsten bleiben die URLs sauber (ohne ?theme=).
  function syncLinks(theme) {
    const keep = theme !== sysTheme();
    document.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href");
      // Nur interne Seiten (relative Pfade auf *.html), keine http/https/mailto-Links.
      if (!/^[./a-zA-Z0-9_-]+\.html/.test(href)) return;
      const [beforeHash, hash] = href.split("#");
      const q = beforeHash.indexOf("?");
      const path = q === -1 ? beforeHash : beforeHash.slice(0, q);
      const params = new URLSearchParams(q === -1 ? "" : beforeHash.slice(q + 1));
      if (keep) params.set("theme", theme);
      else params.delete("theme");
      a.setAttribute(
        "href",
        path + (params.toString() ? "?" + params : "") + (hash ? "#" + hash : "")
      );
    });
  }

  const themeToggle = document.getElementById("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      explicit = next !== sysTheme();
      // Wahl in die aktuelle URL spiegeln (Reload/Weitergeben behalten sie), ohne neuen History-Eintrag.
      try {
        const url = new URL(location.href);
        if (explicit) url.searchParams.set("theme", next);
        else url.searchParams.delete("theme");
        history.replaceState(history.state, "", url);
      } catch {
        /* file://: replaceState nicht erlaubt – die Links tragen die Wahl trotzdem. */
      }
      syncLinks(next);
      applyTheme();
      // Kurzer Pop-Effekt des Icons (CSS-Klasse .spin).
      themeToggle.classList.add("spin");
      setTimeout(() => themeToggle.classList.remove("spin"), 550);
    });
  }

  /* ---------- Mobile-Navigation ---------- */
  const navToggle = document.getElementById("navToggle");
  const nav = document.getElementById("mainNav");

  if (navToggle && nav) {
    const closeNav = () => {
      document.body.classList.remove("nav-open");
      navToggle.setAttribute("aria-expanded", "false");
    };

    navToggle.addEventListener("click", () => {
      const open = document.body.classList.toggle("nav-open");
      navToggle.setAttribute("aria-expanded", String(open));
    });

    nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeNav));

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeNav();
    });
  }

  /* ---------- Scroll-Reveal & Stagger (respektiert prefers-reduced-motion) ---------- */
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!reducedMotion && "IntersectionObserver" in window) {
    document.body.classList.add("js-ready");
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          io.unobserve(el);
          // Bilder erst enthüllen, wenn sie geladen sind – sonst läuft der Vorhang ins Leere.
          if (el.tagName === "IMG" && !el.complete) {
            el.addEventListener("load", () => el.classList.add("revealed"), { once: true });
            el.addEventListener("error", () => el.classList.add("revealed"), { once: true });
            continue;
          }
          entry.target.classList.add("revealed");
          // Stagger-Kinder: nach Abschluss die Animation lösen (.done),
          // damit Hover-Effects auf Karten & Buttons weiterhin greifen.
          entry.target.addEventListener(
            "animationend",
            () => entry.target.classList.add("done"),
            { once: true }
          );
        }
      },
      // threshold 0 + negativer Rand unten: greift auch bei Elementen, die höher als der
      // Bildschirm sind (bei 0.12 wurden z. B. lange Feeds nie sichtbar).
      { threshold: 0, rootMargin: "0px 0px -8% 0px" }
    );

    // Erst starten, wenn die Markdown-Inhalte da sind (sonst fehlen ihnen die Effekte)
    mdReady.then(() => {
      motionStarted = true;
      document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

      // C: Karten an die Scroll-Position koppeln, wo der Browser das kann (sonst Stagger wie bisher).
      const scrollDriven = window.CSS && CSS.supports("animation-timeline: view()");
      const scrollTiedSel = ".card-grid > .card, .contact-grid > .card";

      // D: Porträts mit Vorhang-Enthüllung statt Hochgleiten.
      document.querySelectorAll("main img.portrait").forEach((img) => {
        img.classList.add("img-reveal");
        io.observe(img);
      });

      // Stagger: direkte Kinder einer .stagger-Gruppe erscheinen nacheinander (Index -> Delay).
      document.querySelectorAll(".stagger").forEach((group) => {
        let i = 0;
        Array.from(group.children).forEach((child) => {
          if (child.classList.contains("img-reveal")) return;
          // Eigene Animation (z. B. Bluesky-Feed): sofort sichtbar, nicht staggern.
          if (child.hasAttribute("data-no-reveal")) {
            child.classList.add("revealed", "done");
            return;
          }
          // Verschachtelte Gruppe: der Container selbst steht sofort, seine Kinder animieren.
          if (child.classList.contains("stagger")) {
            child.classList.add("revealed", "done");
            return;
          }
          if (scrollDriven && child.matches(scrollTiedSel)) {
            child.classList.add("scroll-tied");
            return;
          }
          child.style.setProperty("--d", Math.min(i++, 5) * 90 + "ms");
          io.observe(child);
        });
      });
      if (scrollDriven) {
        document.querySelectorAll(scrollTiedSel).forEach((el) => el.classList.add("scroll-tied"));
      }

      // Wave-Divider: beim Reveal schießen die Equalizer-Bars hoch (CSS: eqRise → eqPulse).
      document.querySelectorAll(".wave-divider").forEach((el) => io.observe(el));

      // Überschriften wortweise enthüllen: JS splittet sie in Wort-Spans;
      // Headlines mit Markup (Links etc.) oder nur einem Wort bleiben intakt.
      const splitHeading = (el) => {
        if (el.children.length > 0) return;
        const text = el.textContent.trim();
        const words = text.split(/\s+/);
        if (!text || words.length < 2) return;
        el.classList.add("words");
        el.setAttribute("aria-label", text); // Screenreader lesen den vollständigen Text
        el.textContent = "";
        words.forEach((word, i) => {
          const outer = document.createElement("span");
          outer.className = "word";
          outer.setAttribute("aria-hidden", "true");
          const inner = document.createElement("span");
          inner.textContent = word;
          inner.style.setProperty("--wd", i * 70 + "ms");
          outer.appendChild(inner);
          el.appendChild(outer);
          if (i < words.length - 1) el.appendChild(document.createTextNode(" "));
        });
        io.observe(el);
      };
      document.querySelectorAll("main h1, main h2").forEach(splitHeading);
    });
  }

  /* ---------- B: Header reagiert aufs Scrollen ----------
     Hysterese (an ab 48 px, aus unter 16 px), damit nichts an der Schwelle flackert. */
  const header = document.querySelector(".site-header");
  if (header) {
    let ticking = false;
    const update = () => {
      ticking = false;
      const y = window.scrollY;
      if (y > 48) header.classList.add("is-scrolled");
      else if (y < 16) header.classList.remove("is-scrolled");
    };
    window.addEventListener("scroll", () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();
  }

  /* ---------- E: Sprechblase meldet sich, wenn man zurück zum Hero scrollt ---------- */
  const heroMedia = document.querySelector(".hero-media");
  const bubble = heroMedia && heroMedia.querySelector(".speech-bubble");
  if (bubble && !reducedMotion && "IntersectionObserver" in window) {
    let leftOnce = false;
    new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) { leftOnce = true; return; }
        if (!leftOnce) return; // nicht beim ersten Laden – da ploppt sie ohnehin auf
        bubble.classList.remove("ping");
        void bubble.offsetWidth; // Animation neu starten
        bubble.classList.add("ping");
      },
      { threshold: 0.35 }
    ).observe(heroMedia);
  }

})();
