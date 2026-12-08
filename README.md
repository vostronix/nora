# stimmKlar* – Website

Statische Website für die Praxis **stimmKlar*** (Nora Klar, Logopädie & Stimmtraining, Berlin Friedrichshain), basierend auf dem [Brand Guide](../docs/brand.md).

## Struktur

```
website/
├── index.html          Start
├── ueber-mich.html     Über mich
├── leistungen.html     Leistungen
├── aktuelles.html      Aktuelles (Termine, Praxiseröffnung)
├── presskit.html       Presseinformationen & Bildmaterial
├── termin-buchen.html  Termin buchen / Kontakt
├── impressum.html      Impressum
├── robots.txt          Crawl-Regeln und Sitemap-Verweis
├── sitemap.xml         Sitemap der öffentlichen Seiten
├── css/style.css       Gemeinsames Styling (Light + Dark Theme, Mobile-First)
├── js/theme.js         Initial-Theme aus System/Browser (vor dem Body-Paint)
└── js/site.js          Theme-Toggle (Wahl via ?theme= über Seiten hinweg), Mobile-Nav, Header-Scroll, Scroll-Reveal & Stagger, Bild-Vorhang, Sprechblasen-Ping
```

## Brand-Guide-Umsetzung

- **Fonts:** Outfit 600 (Headings), DM Sans 400/700 (Body), Nunito Sans 700 (Buttons) – via Google Fonts.
- **Farben (Light):** Pink `#EB52AD` (Hintergrund, Farbbänder), Hero als heller Verlauf Weiß → helles Pink `#FDE4F3` mit dunklem Text (Kontrast zur pinken Seite, wie im Dark-Mode), Lilac `#C28EC4` (Links & Akzente, Hover `#B07AB2`), Selection `#FADA89` (Eyebrow-Chips, Highlights), Action Blue `#1D21E2`, Action Hover `#3014D2`, Text `#3A3A3A`.
- **Farben (Dark):** Background `#1C0E17` (dunkles Pflaume), Surface `#2A1622`, Elevated/Footer `#3A2030`, Text `#FFFFFF`, Muted `#D8C2D0`, Border `#4D2A40`, Pink Light `#F27BC2` (Links), CTA Action Blue `#1D21E2` – per Toggle umschaltbar; das Initial-Theme folgt immer der System-/Browser-Einstellung (`prefers-color-scheme`). Eine explizite Wahl wird über Seiten hinweg als `?theme=` in den internen Links mitgeführt (ohne `localStorage` – funktioniert auch bei direkt geöffneten HTML-Dateien, deren `file://`-Seiten kein gemeinsames Storage teilen).
- **Radii:** Buttons Vollkapsel (`9999px`), Karten `8px`.
- **SEO:** Seitenspezifische Titel/Beschreibungen, Canonical- und Open-Graph-Metadaten, LocalBusiness-JSON-LD auf der Startseite sowie `robots.txt` und `sitemap.xml`.

## Design & Mobile

- Sticky Header mit Blur-Effekt, auf Mobile ein ausfaltbares Menü (Hamburger-Button) mit großen Touch-Targets
- Hero: auf Mobil Text oben, Porträt darunter; auf Desktop nebeneinander. Porträt steht bündig auf der Unterkante der Sektion, die Sprechblase sitzt an seiner Ecke
  (überdeckt keinen Text). Hero-Bild komprimiert als `assets/nora-klar-hero.webp` (~85 KB statt 2,3 MB)
- Dekorativer Lilac-Glow im Hero, Pride-Farblinie unter dem Header,
  Willkommens-Pills („trans* · inter* · nicht-binär willkommen“) & Sprechblasen-Motiv
  (animierte Blase mit Sound-Bögen, statt Equalizer-Balken),
  sanfte Scroll-Reveal- & Stagger-Animationen (respektieren `prefers-reduced-motion`)
- Scroll-Animationen (alle respektieren `prefers-reduced-motion`):
  - **Seitenwechsel** blenden weich über (Cross-Document View Transitions, Header bleibt stehen) – Chrome/Edge/Safari, sonst normaler Seitenwechsel
  - **Header** wird beim Scrollen kompakter (kleineres Logo, Schatten) – ohne Layout-Sprung, per sticky-`top`
  - **Karten** sind an die Scroll-Position gekoppelt (`animation-timeline: view()`), wo unterstützt; sonst Stagger per IntersectionObserver
  - **Bilder** (Hero-Porträt, Über-mich-Porträt) enthüllen sich wie ein Vorhang von unten
  - **Sprechblase** ploppt nach dem Laden auf und meldet sich mit einem Ping, wenn man zum Hero zurückscrollt
- Fluide Typografie (`clamp()`), Fokus-Ringe für Tastatur-Navigation, Skip-Link, Favicon als Inline-SVG
- Footer (Light) in Pink Deep wie der Header – weißer Text AA-konform (4.8:1); auf Touch-Geräten keine „klebenden“ Hover-Sprünge

## Lokal ansehen

Kein Build-Schritt nötig – einfach `index.html` im Browser öffnen oder z. B. starten:

```sh
cd website
python3 -m http.server 8000
# → http://localhost:8000
```

## Inhalte bearbeiten

Die redaktionellen Texte liegen als normale Markdown-Dateien in `website/content/`.
HTML-Dateien und Layout müssen dafür nicht verändert werden.

- `ueber-mich.html` → `content/ueber-mich.md`
- `leistungen.html` → `content/leistungen-intro.md`
- `aktuelles.html` → `content/aktuelles.md`
- `presskit.html` → Presseinformationen und Bildmaterial direkt in der HTML-Datei
- `termin-buchen.html` → `content/termin-buchen.md`
- `impressum.html` → `content/impressum.md`
- Startseite → `content/start-was-ich-tue.md`

Markdown unterstützt Überschriften (`## Titel`), Absätze, Listen (`- Punkt`),
**fette Texte**, *kursiven Text* und Links (`[Text](adresse)`).
Bei der Seite „Aktuelles“ erzeugt jede `## Überschrift` automatisch einen
eigenen News-Kasten.
