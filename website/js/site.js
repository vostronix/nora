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
