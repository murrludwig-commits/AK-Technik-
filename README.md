# AK-Technik KI

Eine schlanke KI-Chat-Webseite. Läuft im Browser, auf dem iPad und auf dem Handy – ohne eigenen Server.

**Online:** <https://murrludwig-commits.github.io/AK-Technik-/>

## So benutzt du sie

1. Seite öffnen. Beim ersten Mal erscheint **„API-Schlüssel“**.
2. Schlüssel einfügen – der Anbieter wird automatisch erkannt:
   | Schlüssel beginnt mit | Anbieter | Schlüssel bekommst du bei |
   | --- | --- | --- |
   | `AQ.` (neu) oder `AIza` (alt) | Google Gemini | aistudio.google.com → „Get API key“ (kostenlos) |
   | `sk-` | OpenAI (ChatGPT) | platform.openai.com → „API keys“ |
   | `sk-ant-` | Claude (Anthropic) | console.anthropic.com → „API Keys“ |
3. **„Speichern & testen“** – nach ein paar Sekunden steht dort „✓ Verbindung klappt“.
4. Losschreiben. **Enter** sendet, **Umschalt + Enter** macht eine neue Zeile.

Tipp fürs iPad: In Safari **Teilen → „Zum Home-Bildschirm“** – dann startet die KI wie eine App.

## Wo liegt mein Schlüssel?

- **Nur auf deinem Gerät**, verschlüsselt (AES-GCM; der Geräteschlüssel ist nicht auslesbar).
- Er steht **nirgends im Code** und nicht auf GitHub. Wer die Seite öffnet, bekommt deinen Schlüssel nicht –
  jede Person trägt ihren eigenen ein.
- Er wird nur an den jeweiligen Anbieter gesendet (Google, OpenAI oder Anthropic).
- „Nur diese Sitzung“ speichert gar nichts; „Schlüssel löschen“ entfernt ihn sofort.

## Was die KI selbst erledigt

- **Modell automatisch:** Sie fragt den Anbieter, welche Modelle dein Schlüssel nutzen darf. Bei Gemini wird
  `gemini-4-flash-lite` bevorzugt, sonst das neueste stabile Flash-Modell.
- **Abgeschaltete Modelle oder Limit 0:** Meldet Google 404 oder 429 für ein Modell, nimmt sie das nächste und
  merkt es sich.
- **Kein Endlos-Warten:** Zeitlimits für jede Anfrage; während sie denkt, laufen die Sekunden mit, „Stopp“ bricht ab.
- **Ehrliche Fehlermeldungen** mit dem Originaltext des Anbieters.
- Der Chat bleibt auf dem Gerät gespeichert; **＋** startet einen neuen Chat.

## Für Entwickler

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # fertige Seite in dist/
```

Aufbau: `src/ai/` (Gemini, OpenAI, Claude), `src/secret.ts` (verschlüsselter Schlüssel), `src/main.ts` (Oberfläche),
`src/markdown.ts` (sichere Darstellung der Antworten). Bei jedem Push auf `main` baut GitHub Actions die Seite
und veröffentlicht sie auf GitHub Pages (`.github/workflows/pages.yml`).
