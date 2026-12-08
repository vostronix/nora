# Texte der Website bearbeiten

Die Texte in diesem Ordner werden beim Öffnen der Seite automatisch geladen.
Datei ändern, speichern, Seite neu laden – fertig.

| Datei | Seite |
|---|---|
| `start.md` | Startseite – komplett (siehe unten) |
| `ueber-mich.md` | Über mich |
| `leistungen-intro.md` | Leistungen, Einleitung |
| `aktuelles.md` | Aktuelles – jeder `##`-Abschnitt wird eine eigene Karte |
| `termin-buchen.md` | Termin buchen, Hinweiskasten |
| `impressum.md` | Impressum |

## Was geht

```
## Überschrift            (in aktuelles.md: Titel einer Karte)
**fett**   *kursiv*
[Linktext](https://beispiel.de)   [E-Mail](mailto:info@noraklar.de)   [Seite](leistungen.html)
- Listenpunkt
1. nummerierter Punkt
> Zitat
---                       (Trennlinie)
![Bildbeschreibung](assets/bild.webp)
```

- Leerzeile = neuer Absatz.
- Zeilenumbruch innerhalb eines Absatzes: Zeile mit zwei Leerzeichen beenden.
- Ein Sternchen direkt hinter einem Wort bleibt stehen: `trans*`, `stimmKlar*`.

## Startseite (`start.md`)

- Erster Absatz: kleine Zeile über der großen Überschrift
- `# …`: große Überschrift
- Absätze danach: Einleitung
- Liste (`- …`): die runden Hinweise unter der Einleitung
- Jeder `## Abschnitt` wird ein eigener Bereich (abwechselnd hell/getönt).
  Mit `### Titel` darin entstehen Karten (die Icons werden der Reihe nach
  vergeben), ohne `###` steht der Text in einem Kasten.
- Ein Absatz, der nur aus Links besteht, wird zu Buttons, z. B. `[App öffnen](../app/)`.
- Ein Bereich mit Bild (`![…](assets/…)`) und ohne `###` bekommt Text links,
  Bild rechts im Handy-Rahmen (so wie „Üben mit der App“).
- Bild, Sprechblase und die Buttons „Termin buchen“ / „Mehr über mich“ oben sind fest.

## Lokal ansehen

Im Ordner `website` einen Server starten und http://127.0.0.1:8000/ öffnen:

```sh
python3 -m http.server 8000
```

Direkt per Doppelklick geöffnete Seiten (`file://`) laden die Texte nur in
Firefox – Chrome und Edge blockieren das.
