# AK Technik Center

Digitale Verwaltungs- und Organisationsplattform für den schulischen Arbeitskreis Technik: Inventar, Aufträge, Kalender, Aufgaben, Chat, KI-Assistent, Ausweise und mehr.

- [Masterkonzept](docs/MASTERKONZEPT.md) – was die Plattform können soll
- [Entwicklungsfahrplan](docs/FAHRPLAN.md) – in welcher Reihenfolge und womit sie gebaut wird

**Technik:** Next.js + Supabase (Web-App / PWA)
**Status:** Phase 0 und Phase 1a (Anmeldung, Rollen, Rechte, Einladungen) fertig – als Nächstes Phase 1b.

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

## Datenbank

Migrationen liegen in `supabase/migrations/`, Datenbanktests in `supabase/tests/`. Neue Module werden in `src/lib/modules.ts` eingetragen und erscheinen erst in der Navigation, wenn `available: true` gesetzt ist.
