# AK Technik Center

Digitale Verwaltungs- und Organisationsplattform für den schulischen Arbeitskreis Technik: Inventar, Aufträge, Kalender, Aufgaben, Chat, KI-Assistent, Ausweise und mehr.

- [Masterkonzept](docs/MASTERKONZEPT.md) – was die Plattform können soll
- [Entwicklungsfahrplan](docs/FAHRPLAN.md) – in welcher Reihenfolge und womit sie gebaut wird
- [AK Technik Plan](plan/README.md) – eigenständige, rein lokale Planungs-App (Veranstaltungen, Plakate, Grundrisse/3D) im Ordner `plan/`

**Technik:** Next.js + Supabase (Web-App / PWA)
**Status:** Phase 0, 1a (Anmeldung, Rollen, Rechte, Einladungen) und 2 (Inventar) fertig.

## Entwicklung

Voraussetzung: Node.js 22 oder neuer.

```bash
cp .env.example .env.local   # Supabase-URL und Publishable Key
npm install
npm run dev                  # http://localhost:3000
```

| Befehl | Zweck |
|---|---|
| `npm run lint` | Code-Stil prüfen |
| `npm run typecheck` | TypeScript prüfen |
| `npm test` | Automatische Tests |
| `npm run build` | Produktions-Build |

## Ersteinrichtung

1. App starten und `/einrichtung` öffnen. **Das erste Konto wird Owner** – danach ist diese Seite gesperrt.
2. Weitere Personen über **Benutzer → Einladungen** einladen (Link oder QR-Code).

### Einstellungen im Supabase-Dashboard (einmalig)

- **Authentication → URL Configuration:** *Site URL* auf die Adresse der App setzen und unter *Redirect URLs* `http://localhost:3000/**` sowie die spätere Web-Adresse eintragen.
- **E-Mail-Bestätigung:** Der eingebaute E-Mail-Versand von Supabase schickt nur an Mitglieder des Supabase-Teams. Entweder unter *Authentication → Emails → SMTP Settings* einen eigenen E-Mail-Versand einrichten oder unter *Authentication → Sign In / Providers → Email* „Confirm email“ ausschalten. Der Zugang ist ohnehin durch Einladungen und Freigaben geschützt.

## Veröffentlichen (Vercel)

1. Auf [vercel.com](https://vercel.com) mit dem GitHub-Konto anmelden → **Add New… → Project** → dieses Repository importieren.
2. Framework wird automatisch erkannt (Next.js). Unter **Environment Variables** eintragen:
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://bbayimkhresnlxmdvxky.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = Wert aus `.env.example`
   - **Kein KI-Schlüssel nötig:** AK Info nutzt standardmäßig den *eigenen Schlüssel auf dem Gerät*. Jede Person trägt
     ihren Gemini-, OpenAI- oder Claude-Schlüssel in AK Info unter „Schlüssel“ ein; er bleibt verschlüsselt im Browser
     und geht nie an den Server. Ohne Schlüssel (oder wenn die KI ausfällt) antworten die festen Befehle.
     Nur für die Betriebsart „KI über einen Server-Schlüssel“ gehört ein Schlüssel hierher:
     `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` oder `OPENROUTER_API_KEY`.
3. **Deploy** klicken. Vercel veröffentlicht danach jeden neuen Stand von `main` automatisch.
4. Die Adresse der App (z. B. `https://ak-technik-center.vercel.app`) im Supabase-Dashboard unter **Authentication → URL Configuration** als *Site URL* und unter *Redirect URLs* (`https://…/**`) eintragen.
5. E-Mail-Bestätigung regeln (siehe oben), dann `/einrichtung` öffnen und das Owner-Konto anlegen.

## Datenbank

Migrationen liegen in `supabase/migrations/`, Datenbanktests in `supabase/tests/`. Neue Module werden in `src/lib/modules.ts` eingetragen und erscheinen erst in der Navigation, wenn `available: true` gesetzt ist.
