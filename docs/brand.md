# Brand Guide – stimmKlar* / Nora Klar

## Source of truth

This guide reflects the current CSS in:

- `website/css/style.css` – public website
- `app/styles.css` – Stimmtraining app

The two products share the brand, typography and some accent colors, but their
light-theme surfaces differ. Keep their palettes separate when changing styles.

## Logo

- Website asset: `website/assets/nora-klar-logo.webp`
- The logo uses trans-flag blue (`#5BCEFA`), trans pink (`#F5A9B8`) and white.
- The website displays the logo in the header at up to `200px` wide, with a
  responsive maximum of `52vw`.
- The white wordmark needs a colored or dark background; do not place it directly
  on a white surface.

## Website palette

Defined in `website/css/style.css`. The website supports both light and dark
themes via `html[data-theme]`.

### Light theme

| Role | Color | CSS usage |
| ---- | ----- | --------- |
| Pink | `#EB52AD` | Page background and primary pink accent |
| Pink Deep | `#CE2A8E` | Header background (90% opacity), hover/link color |
| Muted Pink | `#FDE4F3` | Hero, pages and secondary surfaces |
| White | `#FFFFFF` | Cards and surfaces |
| Text | `#3A3A3A` | Text on light surfaces |
| Text on Pink | `#FFFFFF` | All text and text links placed directly on the Pink page background |
| Plum | `#2A0F26` | Text on light buttons, ghost buttons and yellow labels |
| Muted Text | `#5E4B57` | Secondary text |
| Border | `#D991BC` | Borders on light surfaces |
| Sky Blue | `#5BCEFA` | Trans-flag gradient on action buttons and header; `--nav-highlight` is declared but not currently applied |
| Trans Pink | `#F5A9B8` | Trans-flag gradient on action buttons and header |
| Selection | `#FADA89` | Text selection and eyebrow labels |
| Teal | `#518688` | Decorative accents and animated wave gradient |
| Teal Dark | `#426466` | Decorative shadow accent |
| Lilac | `#C28EC4` | Decorative hero glow |

In the light theme, the primary action button has a white fill, dark plum text
(`#2A0F26`) and a trans-flag gradient border (`#5BCEFA`, `#F5A9B8`, `#FFFFFF`).
The ghost button uses a translucent white fill and white border with the same
dark text. The CTA token (`#1D21E2`) is not the visible light-theme button fill.

**Rule: no dark text on pink.** Anything that sits directly on the Pink
(`#EB52AD`) page background – headings, paragraphs, intros, lists, quotes and
text links – is white (`#FFFFFF`); links stay underlined in translucent white.
Dark text (`#3A3A3A`, `#2A0F26`) is only used on light surfaces: white cards,
Muted Pink areas, buttons and yellow labels. In the stylesheet this is the
`html[data-theme="light"] .section:not(.section-muted) > .container > …` rule.
White on Pink reaches about 3.3:1, which meets WCAG AA for large text only;
keep longer body copy on Pink short, or place it on a card.

### Dark theme

| Role | Color | CSS usage |
| ---- | ----- | --------- |
| Background | `#1C0E17` | Page background |
| Surface | `#2A1622` | Cards and panels |
| Elevated Surface | `#3A2030` | Secondary surfaces and footer |
| Text | `#FFFFFF` | Primary text |
| Muted Text | `#D8C2D0` | Secondary text |
| Border | `#835A78` | Dividers and input borders |
| Pink Light | `#F27BC2` | Links and smaller accent text |
| Pink Hover | `#F9A3D6` | Hover state |
| Action Blue | `#1D21E2` | CTA buttons with white text |
| Action Hover | `#3014D2` | CTA hover |
| Teal | `#518688` | Decorative accent |
| Selection | `#FADA89` | Text selection |

The dark-theme primary action button uses Action Blue with white text; the
hover color is Action Hover.

## App palette

Defined in `app/styles.css`; values below are CSS custom properties.

### Light theme

| Role | Color |
| ---- | ----- |
| Background | `#FDE4F3` |
| Surface | `#FFFFFF` |
| Surface High | `#FDE4F3` |
| Text | `#3A3A3A` |
| Muted Text | `#5E4A57` |
| Border | `#835A78` |
| Soft Border | `#F1CFE3` |
| Header | `#CE2A8E` with white text |
| Header Chip | `#E6CBEE` |
| Accent | `#CE2A8E` with white text |
| Soft Accent | `rgba(235, 82, 173, 0.16)` |
| CTA | `#1D21E2`; hover `#3014D2`; text white |
| In-range line | `#CE2A8E` |
| Out-of-range line | `#518688` |
| Chart grid / text | `#F1DCE8` / `#6E5A67` |
| Target line | `#CE2A8E` |
| Guide line | `rgba(29, 33, 226, 0.22)` |
| Success | `#2E6B6D` |
| Error surface / text | `#FFE9EC` / `#C20E35` |
| Selection / text | `#FADA89` / `#000000` |

### Dark theme

| Role | Color |
| ---- | ----- |
| Background | `#1C0E17` |
| Surface | `#2A1622` |
| Surface High | `#3A2030` |
| Text | `#FFFFFF` |
| Muted Text | `#D8C2D0` |
| Border | `#835A78` |
| Soft Border | `#3A2030` |
| Header | `#2A1622` with white text |
| Header Chip | `#C28EC4` |
| Accent | `#EB52AD` with `#1C0E17` text |
| Soft Accent | `rgba(235, 82, 173, 0.2)` |
| CTA | `#1D21E2`; hover `#3014D2`; text white |
| In-range line | `#EB52AD` |
| Out-of-range line | `#C28EC4` |
| Chart grid / text | `#3A2030` / `#D8C2D0` |
| Target line | `#F27BC2` |
| Guide line | `rgba(124, 127, 245, 0.35)` |
| Success | `#8FD3D5` |
| Error surface / text | `#3A2030` / `#F27BC2` |
| Selection / text | `#FADA89` / `#1C0E17` |

## Typography

The CSS font stacks reference:

- Headings and value displays: **Outfit**, weight 600
- Body text: **DM Sans**, weight 400 by default; weight 700 for emphasis
- Buttons and controls: **Nunito Sans**, weight 700

The website also uses Outfit for its wordmark-style text and DM Sans for body
copy. Retain the sans-serif fallbacks declared in each stylesheet.

## Shapes and components

- Buttons, chips and pills: fully rounded (`border-radius: 9999px`)
- Cards and common panels: `8px` radius
- Compact controls: commonly `6px` radius
- Website headings: Outfit 600; `h1` through `h3` scale responsively
- App body: DM Sans at `1rem` with `1.55` line height
- Website body: DM Sans at `1rem` with `1.7` line height

## Brand essence

**Stimme. Sprache. Klarheit.**  
Praxis für Logopädie & Stimmtraining – Nora Klar, Simplonstr. 21,
10245 Berlin (Friedrichshain).
