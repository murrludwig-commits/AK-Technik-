# Browser-Test (Ende zu Ende)

`rollen.e2e.cjs` spielt Owner, Administrator und Mitglied im echten Browser durch
(Anmeldung, Navigation nach Rechten, Benutzerverwaltung, Einladung mit QR-Code,
Rollen & Rechte, Änderungsprotokoll).

> **Nur auf einer leeren Test-Datenbank ausführen!** Der Test legt Konten an,
> und das erste Konto wird Owner.

1. `supabase/tests/e2e_seed.sql` in der Test-Datenbank ausführen (legt drei Konten an, Passwort `Testpasswort123`).
2. App starten: `npm run build && npm start`
3. `E2E_BASE=http://localhost:3000 node tests/e2e/rollen.e2e.cjs`
4. Danach `supabase/tests/e2e_cleanup.sql` ausführen.

Benötigt Playwright mit Chromium.
