# AK Technik Plan

Persönliche Planungsplattform für Veranstaltungen – **ein Benutzer, alle Daten lokal auf dem Gerät, keine Cloud**.
Läuft als Progressive Web App auf iPad, Windows-PC und im Browser, auch offline.

## Die drei Hauptbereiche

| Bereich | Was geht |
|---|---|
| **Veranstaltungsverwaltung** | Anlegen, bearbeiten, duplizieren, archivieren, löschen (Papierkorb) und wiederherstellen · Suche, Filter, Sortierung, Mehrfachbearbeitung · Listen-, Kalender-, Kachel- und Kartenansicht · 6 Phasen als Status · Bilder, Dokumente, Personen, Technik, eigene Zusatzfelder · Erinnerungen/Fristen · Wiederholungen · Verknüpfungen · Statistiken · unbegrenztes Archiv |
| **Plakatdesigner** | DIN A0–A6, quadratisch, eigene Maße, Bildschirmformate · Text, Bild, Logo, Formen, Icons, QR-Codes, Tabellen, Infofelder, Farben/Verläufe, eigene Schriften · Verschieben, Skalieren, Drehen, Kopieren, Gruppieren, Ebenen, Rückgängig/Wiederholen, Zoom, Raster, Hilfslinien, Ausrichten · KI: Entwurf, Verbessern, Texte, Farben, Bildanalyse · Export PDF (Beschnitt + Schnittmarken), PNG, JPG, SVG |
| **Grundriss- & 3D-Planer** | 2D-Editor mit Wänden, Räumen, Messwerkzeug · Objektbibliothek (20 Kategorien, ~80 Objekte, eigene Objekte/Kategorien) · Maße in m/cm/mm · 3D-Ansicht, Begehung, 360°-Rundumblick · 2D und 3D synchron (auch in 3D verschieben/drehen) · Ebenen, Gruppen, Rückgängig · KI-Analyse mehrerer Fotos/PDFs/Skizzen, **geschätzte Maße werden gekennzeichnet** · Export PDF, PNG, SVG, GLB, USDZ (iPad AR), Projektdatei |

Dazu: Dashboard (anpassbar), globale Suche (Strg/⌘+K, auch Dateiinhalte), Favoriten, zuletzt verwendet,
Dateiverwaltung mit Ordnern, Tags, Kategorien, Versionen und KI-Sortierung, KI-Assistent (Text, Sprache, Bilder, PDFs)
mit Freigabesystem, Benachrichtigungen, Verlauf mit Rückgängig, Backups, App-Sperre (PIN + Face ID/Fingerabdruck/Windows Hello).

## Technik

React 19 · TypeScript · Tailwind CSS 4 · Vite · IndexedDB (Dexie) · Service Worker · Three.js · Leaflet · jsPDF · pdf.js

```
src/
  lib/            Datenlogik ohne Oberfläche (DB, Backup, Krypto, Events, Poster, Grundriss, KI)
  lib/ai/         KI-Anbieter (Claude, OpenAI, Gemini, OpenAI-kompatibel) und KI-Funktionen je Bereich
  components/     Wiederverwendbare Bausteine
  features/       Ein Ordner je Bereich (events, poster, floorplan, files, ai, backup, settings, system, dashboard)
```

## Entwicklung

Voraussetzung: Node.js 22.

```bash
cd plan
npm install
npm run dev        # http://localhost:5173
```

| Befehl | Zweck |
|---|---|
| `npm run typecheck` | TypeScript prüfen |
| `npm test` | Automatische Tests (Backups, Verschlüsselung, Termine, Rückgängig, KI-Antwortprüfung) |
| `npm run build` | Produktions-Build nach `dist/` (inkl. Service Worker mit allen Dateien für Offline-Betrieb) |
| `npm run preview` | Build lokal ansehen |

## Veröffentlichen

`dist/` ist eine rein statische Website – sie kann auf jedem Webserver mit HTTPS liegen (z. B. Vercel, Netlify, GitHub Pages,
eigener Server). Ein Backend wird nicht benötigt. Danach:

- **iPad:** Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm“.
- **Windows:** In Edge/Chrome „App installieren“.

## KI-Schlüssel

Schlüssel werden **nicht** im Code oder in Umgebungsvariablen hinterlegt. Du trägst sie in der App unter
*Einstellungen → KI-Anbieter* ein; sie werden mit einem nicht auslesbaren Geräteschlüssel (AES-256-GCM) verschlüsselt in
IndexedDB gespeichert und nie in Backups geschrieben. Anfragen gehen direkt vom Gerät an den Anbieter.
Für Offline-KI kann ein OpenAI-kompatibler lokaler Server (z. B. Ollama, LM Studio) im eigenen Netz eingetragen werden.

## Bewusst (noch) nicht enthalten

Wird in der App jeweils klar als „noch nicht verfügbar“ angezeigt:

- Bearbeiten von Word/Excel/PowerPoint direkt in der App (Workaround: herunterladen, extern bearbeiten, als neue Version hochladen)
- Erstellen von .xlsx/.pptx (Ersatz: CSV bzw. Word .docx)
- Direkte Übertragung im lokalen WLAN (Browser-Apps können das nicht; Ersatz: Exportdatei, AirDrop, USB)
- Export des 360°-Rundumblicks als Panoramabild
- E-Mail-Versand durch die App selbst (ohne Server unmöglich; stattdessen fertiger E-Mail-Entwurf)
- Erinnerungen bei komplett geschlossener App (bräuchte einen Push-Server)
