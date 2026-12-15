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

## Inventar (Phase 2)

- `inventar.e2e.cjs`: Lagerorte, Gerät mit Foto anlegen, Ausleihe, Reservierung mit Konflikt, Rückgabe, Scan per Eingabe, Export, Etiketten, Rechte eines Mitglieds. Erwartet `testfoto.png` in `E2E_OUT`.
- `kamera.e2e.cjs`: echter Kamera-Scan mit simulierter Kamera. Vorbereitung: QR-Code des Geräts als Video `qr.y4m` in `E2E_OUT` (z. B. mit ffmpeg aus einem PNG), Geräte-ID in `E2E_ITEM_ID`.
- Fotos lassen sich nicht per SQL löschen: vor `e2e_cleanup.sql` zuerst `fotos-aufraeumen.mjs` ausführen (`URL` und `KEY` = Supabase-URL und Publishable Key).

## Ausweis

- `ausweis.e2e.cjs`: Profilfoto hochladen, „Mein Ausweis“ mit QR-Code, Admin scannt den Code mit simulierter Kamera (ffmpeg nötig) und sieht „Ausweis gültig“. Erwartet `gesicht.jpg` in `E2E_OUT`.

## Aufträge und Kalender (Phase 3)

- `auftraege-kalender.e2e.cjs`: Auftrag mit Aufbau/Abbau anlegen, Team, Gerät reservieren, Checkliste, Status, Konflikte, Kalenderansichten, eigene und ganztägige Termine, iCal-Export, Zusage und Abhaken durch ein Mitglied. Erwartet mindestens ein Gerät im Inventar.

## AK Info (KI)

- `ak-info.e2e.cjs`: Sprechblase (antippen, gedrückt halten zum Verschieben, Position bleibt), Chat, Restanzahl, Fehleranzeige, Owner-Einstellungen, Tageslimit-Warnung, Ein-Personen-Sperre. Läuft mit `GEMINI_API_KEY=platzhalter` (prüft dann die Fehleranzeige).
