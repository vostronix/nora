# AT-Protocol-Login für die Stimmtraining-App

Die App (`app/`) hat keinen Build-Schritt. Die OAuth-Bibliothek
`@atproto/oauth-client-browser` wird deshalb einmal hier gebündelt und als
`app/vendor/atproto-oauth.js` eingecheckt.

## Bundle neu bauen (z. B. für ein Update der Bibliothek)

```sh
cd tools/atproto-oauth
npm install
npx esbuild entry.js --bundle --format=esm --minify --target=es2020 \
  --legal-comments=eof --outfile=../../app/vendor/atproto-oauth.js
```

Danach in `app/sw.js` die `VERSION` erhöhen.

## Adresse der App

Login über OAuth braucht eine feste HTTPS-Adresse. Eingetragen ist
`https://vostronix.github.io/nora/app/`. Ändert sich die Adresse, an **zwei**
Stellen anpassen:

- `app/client-metadata.json`: `client_id`, `client_uri`, `logo_uri`, `redirect_uris`
  (die `client_id` muss exakt die URL dieser Datei sein)
- `app/sync.js` braucht keine Änderung, solange `client-metadata.json` im
  App-Ordner liegt

Lokal (`http://127.0.0.1:<port>/`) läuft der Login ohne veröffentlichte
Metadaten als „Loopback-Client“. Wer die App über `localhost` öffnet, wird
beim Anmelden automatisch auf `127.0.0.1` umgeleitet.

## Was im Konto gespeichert wird

Records in diesen Sammlungen (NSIDs unter der GitHub-Pages-Domain):

| Sammlung | Inhalt | Schlüssel |
|---|---|---|
| `io.github.vostronix.stimmklar.session` | Übungseinheiten (Freies Üben) | Zeitstempel (ms) |
| `io.github.vostronix.stimmklar.exercise` | Ergebnisse der geführten Übungen | Zeitstempel (ms) |
| `io.github.vostronix.stimmklar.recording` | Aufnahmen: Audio als Blob + Tonkurve | Zeitstempel (ms) |
| `io.github.vostronix.stimmklar.settings` | Zielfrequenz, Toleranz, Empfindlichkeit, Tagesziel | `self` |

Das AT Protocol kennt keine Kommazahlen, daher Millisekunden statt Sekunden
(`voicedMs`) und Tonkurven als Zehntel-Hertz (`trackHz10`, `0` = Pause).

Die Berechtigung ist auf genau diese Sammlungen, `blob:audio/*` und die
Chat-Methoden (siehe unten) beschränkt. **Alle Daten im Konto sind öffentlich
lesbar** – darauf weist der Login-Dialog hin. Die Synchronisierung ist
abschaltbar: Wer sich nur für den Chat anmeldet, startet ohne Sync.

## Chat mit Nora (`app/chat.js`)

Direktnachrichten laufen über den Bluesky-Chatdienst
(`chat.bsky.convo.*`, Header `atproto-proxy: did:web:api.bsky.chat#bsky_chat`).
Berechtigt sind nur `getConvoForMembers`, `getConvo`, `getMessages`,
`sendMessage` und `updateRead`. Bluesky-DMs sind nicht öffentlich, aber auch
nicht Ende-zu-Ende-verschlüsselt.

- Empfängerin: `NORA_DID` oben in `app/chat.js`. **Zurzeit Testkonto
  @handpan.school** (`did:plc:h7o2lcsgsfu2erkefsebetud`) – vor dem
  Veröffentlichen durch Noras eigene DID ersetzen (z. B. über
  `https://bsky.social/xrpc/com.atproto.identity.resolveHandle?handle=…`).
- Im Bluesky-Konto der Empfängerin muss unter *Einstellungen → Chat* „Nachrichten
  erlauben von: Alle“ eingestellt sein (oder „Accounts, denen ich folge“, dann
  kommen nur Nachrichten von gefolgten Konten an). Sonst zeigt die App einen
  Hinweis mit E-Mail-Adresse.
- Wer sich vor dem Chat-Update angemeldet hat, muss sich einmal neu anmelden,
  um die Chat-Berechtigung zu erteilen – die App bietet das selbst an.
