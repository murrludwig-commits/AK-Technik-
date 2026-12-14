# AK Technik Center

Digitale Verwaltungs- und Organisationsplattform für den schulischen Arbeitskreis Technik: Inventar, Aufträge, Kalender, Aufgaben, Chat, KI-Assistent, Ausweise und mehr.

- [Masterkonzept](docs/MASTERKONZEPT.md) – was die Plattform können soll
- [Entwicklungsfahrplan](docs/FAHRPLAN.md) – in welcher Reihenfolge und womit sie gebaut wird

**Technik:** Next.js + Supabase (Web-App / PWA)
**Status:** Phase 0 (Projektfundament) fertig – als Nächstes Phase 1 (Anmeldung, Rollen, Rechte).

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

Datenbank-Migrationen liegen in `supabase/migrations/`. Neue Module werden in `src/lib/modules.ts` eingetragen und erscheinen erst in der Navigation, wenn `available: true` gesetzt ist.
