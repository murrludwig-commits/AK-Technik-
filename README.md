# AK Technik Center

Digitale Verwaltungs- und Organisationsplattform für den schulischen Arbeitskreis Technik: Inventar, Aufträge, Kalender, Aufgaben, Chat, KI-Assistent, Ausweise und mehr.

- [Masterkonzept](docs/MASTERKONZEPT.md) – was die Plattform können soll
- [Entwicklungsfahrplan](docs/FAHRPLAN.md) – in welcher Reihenfolge und womit sie gebaut wird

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
   - Für AK Info mindestens **einen** KI-Schlüssel (geheim, nur hier eintragen):
     `GEMINI_API_KEY` (Google), `ANTHROPIC_API_KEY` (Claude), `OPENAI_API_KEY` (ChatGPT) oder `OPENROUTER_API_KEY` (viele KIs).
     Anbieter und Modell werden danach in der App unter **AK Info → Einstellungen** gewählt.
3. **Deploy** klicken. Vercel veröffentlicht danach jeden neuen Stand von `main` automatisch.
4. Die Adresse der App (z. B. `https://ak-technik-center.vercel.app`) im Supabase-Dashboard unter **Authentication → URL Configuration** als *Site URL* und unter *Redirect URLs* (`https://…/**`) eintragen.
5. E-Mail-Bestätigung regeln (siehe oben), dann `/einrichtung` öffnen und das Owner-Konto anlegen.

## Datenbank

Migrationen liegen in `supabase/migrations/`, Datenbanktests in `supabase/tests/`. Neue Module werden in `src/lib/modules.ts` eingetragen und erscheinen erst in der Navigation, wenn `available: true` gesetzt ist.
