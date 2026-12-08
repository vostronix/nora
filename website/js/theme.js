// stimmKlar* – Setzt das Initial-Theme vor dem Body-Paint (vermeidet Light-Flash).
// ?theme=light|dark hat Vorrang; ansonsten die System-/Browser-Einstellung.
(function () {
  const t = new URLSearchParams(location.search).get("theme");
  const dark = ["light", "dark"].includes(t)
    ? t === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
})();
// Markdown-Bereiche bis zum Laden ausblenden (js/site.js entfernt die Klasse, spätestens nach 1,5 s)
document.documentElement.classList.add("md-pending");
