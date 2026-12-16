# AK Technik Center – Entwicklungsfahrplan

**Stand:** 15.12.2026 · **Grundlage:** [`MASTERKONZEPT.md`](./MASTERKONZEPT.md) (Version 1.0) · **Design:** Design-Entwurf „AK Technik Center – Design-Entwurf“ (17 Bildschirme, Navigation auf allen Geräten unten)

Dieser Fahrplan beschreibt, **in welcher Reihenfolge** das AK Technik Center gebaut wird, **wie** es technisch aufgebaut ist und **was** am Ende jeder Phase wirklich funktionieren muss. Er ist ein Arbeitsdokument und wird nach jeder Phase aktualisiert.

---

## 1. Grundprinzipien

1. **Fundament zuerst.** Anmeldung, Rollen, Berechtigungen und Protokollierung kommen vor allen anderen Modulen. Jedes spätere Modul baut darauf auf (Konzept §4, Regel 6).
2. **Jede Phase liefert etwas Echtes.** Am Ende einer Phase ist das Modul produktiv nutzbar: Daten werden dauerhaft gespeichert, es gibt keine Platzhalter-Buttons und keine erfundenen Daten (Regeln 1–4).
3. **Rechte werden in der Datenbank geprüft.** Jede Tabelle wird durch Row Level Security (RLS) geschützt. Die Oberfläche blendet nur aus, die Datenbank entscheidet (Regel 6).
4. **Alles Wichtige wird protokolliert.** Ein zentrales Änderungsprotokoll (`audit_log`) gibt es ab Phase 0, alle Module schreiben hinein (Regel 5).
5. **Getestet wird pro Modul.** Jede Phase bringt automatische Tests mit, vor allem für die Berechtigungen (Regel 13).
6. **Ehrlich bei Grenzen.** Was als Web-App nicht oder nur eingeschränkt geht, wird gekennzeichnet (siehe Abschnitt 6), statt es vorzutäuschen.

---

## 2. Technische Architektur

| Baustein | Technik | Wofür |
|---|---|---|
| Frontend | **Next.js** (App Router, TypeScript, React) | Eine Oberfläche für iPhone, iPad, Android, Windows und Browser |
| Installierbare App | **PWA** (Progressive Web App) | Auf dem Home-Bildschirm installierbar, Push-Benachrichtigungen, Offline-Grundfunktionen |
| Datenbank | **Supabase Postgres** | Alle Daten, Transaktionen, Volltextsuche |
| Anmeldung | **Supabase Auth** | E-Mail/Passwort, Apple, Google, Passkeys (WebAuthn), Zwei-Faktor |
| Rechteprüfung | **Postgres Row Level Security** + Datenbankfunktion `has_permission()` | Serverseitige Prüfung jeder Abfrage |
| Echtzeit | **Supabase Realtime** | Chat, Live-Aktualisierung von Aufträgen, Inventar und Kalender auf allen Geräten |
| Dateien | **Supabase Storage** | Fotos, Anleitungen, Dokumente, Sprachnachrichten, mit Zugriffsregeln |
| Serverlogik | **Next.js Server Actions** + **Supabase Edge Functions** | KI-Aufrufe, Exporte, Ausweis-Signaturen, geplante Aufgaben |
| Geplante Jobs | **Postgres `pg_cron`** | Austritt nach Schuljahresende, Erinnerungen, Backup-Prüfung |
| KI | KI-Anbieter über eine eigene Schnittstelle (Anbieter noch offen, siehe §5) | KI-Assistent mit Werkzeugen, die die Benutzerrechte beachten |
| Hosting | Frontend z. B. **Vercel**, Datenbank **Supabase in der EU (Frankfurt)** | DSGVO-konforme Datenhaltung |

### 2.1 Modulstruktur im Code

```
app/                  Seiten (Dashboard, Inventar, Aufträge, …)
modules/
  core/               Anmeldung, Benutzer, Rollen, Rechte, Protokoll
  inventory/          Inventar und Lager
  orders/             Aufträge und Veranstaltungen
  calendar/           Kalender und Termine
  tasks/              Aufgaben und Teams
  chat/               Chat und Benachrichtigungen
  files/              Dateien und Vorlagen
  badges/             Ausweise
  ai/                 KI-Assistent
  stats/              Statistiken und Berichte
  system/             Owner-Systemsteuerung, Backups, Wartung
supabase/migrations/  Datenbankschema, versioniert
tests/                Automatische Tests
```

Jedes Modul ist eigenständig (eigene Tabellen, eigene Seiten, eigene Tests). Module kommunizieren über klar definierte Funktionen und über die Datenbank, zum Beispiel: Auftrag → reserviert Inventar → erzeugt Termin → verteilt Aufgaben.

---

## 3. Datenmodell (Kern)

Dies ist eine Übersicht. Die genauen Spalten entstehen in der jeweiligen Phase.

**Benutzer und Rechte (Phase 1)**
- `profiles`: Name, Klasse, Schuljahr, Eintritt, Austritt, Mitgliedsnummer, Telefon (mit Sichtbarkeit), Aufgabenbereich, `is_owner`, `hidden_from_member_list`
- `roles`: Owner, Administrator, Mitarbeiter, Mitglied, Ehemaliges Mitglied, Besucher sowie eigene Rollen
- `permissions`: Katalog der einzelnen Rechte, z. B. `inventory.view` oder `inventory.edit`
- `role_permissions`, `user_roles`, `user_permission_overrides` (individuelle Rechte, auch zeitlich begrenzt)
- `invitations`: Einladungen per Link oder QR-Code
- `devices`, `sessions_log`: Geräteverwaltung und Anmeldeverlauf
- `audit_log`: wer, was, wann, vorher/nachher, Quelle (Mensch oder KI)

**Inventar (Phase 2):** `item_categories`, `locations` (Lager → Regal → Fach), `items`, `item_tags` (QR/NFC-Kennung, zufällig, ohne persönliche Daten), `item_condition_history`, `loans`, `reservations`, `stock_minimums`

**Aufträge und Kalender (Phase 3):** `order_types`, `orders`, `order_status_history`, `order_members`, `order_items` (verknüpft mit `reservations`), `checklists`, `checklist_items`, `calendars` (genau 3), `events`, `event_attendees`, `school_years` (Ferien, Austrittstermine)

**Aufgaben (Phase 4):** `task_types`, `tasks`, `task_assignees`, `task_comments`, `teams`, `team_members`

**Kommunikation (Phase 5):** `conversations` (Typen: Einzel, Gruppe, Klasse, Team, Auftrag, zentral), `conversation_members`, `messages`, `message_attachments`, `notifications`, `notification_settings`, `push_subscriptions`

**Dateien und Vorlagen (Phase 6):** `folders`, `files`, `file_versions`, `file_shares`, `template_types`, `templates`, `template_versions`

**Ausweise (Phase 7):** `badges`, `badge_designs`, `badge_scans`

**KI (Phase 8):** `ai_settings`, `ai_assistants`, `ai_conversations`, `ai_messages`, `ai_actions` (vorgeschlagen / bestätigt / ausgeführt / abgelehnt), `ai_usage` (Kosten und Limits), `knowledge_documents`

**System (Phase 10):** `system_settings`, `feature_flags`, `system_messages`, `backup_runs`

---

## 4. Phasen

Jede Phase endet mit einer **Abnahme**: Du testest das Modul, danach geht es weiter. Die Reihenfolge ist so gewählt, dass jedes Modul nur auf bereits fertigen Modulen aufbaut.

### Phase 0 – Projektfundament
**Ziel:** Ein lauffähiges, leeres Gerüst im endgültigen Design.
- Next.js-Projekt mit TypeScript, Lint, Formatierung
- Supabase-Projekt (EU-Region), Migrationen im Repository
- Design-Grundlagen aus dem Entwurf: Farben, Schrift, Abstände, Bausteine (Karte, Button, Schalter, Tabelle, Statuschip)
- App-Hülle mit **unterer Navigation auf allen Geräten**
- PWA-Grundgerüst (installierbar)
- `audit_log` und Fehlerprotokoll
- Automatische Tests und Prüfungen bei jedem Push (GitHub Actions)

**Fertig, wenn:** Die App lässt sich öffnen und installieren, die Navigation funktioniert, und die Tests laufen automatisch. Seiten, deren Modul noch nicht gebaut ist, sind **nicht** in der Navigation (Regel 2).

### Phase 1 – Anmeldung, Benutzer, Rollen und Rechte *(Konzept §2, §3, §4, §12.1, §12.2)*
- Anmeldung mit E-Mail/Benutzername und Passwort, Google, Apple und Passkey; PIN als Schnellentsperrung auf bekannten Geräten
- Zwei-Faktor-Authentifizierung, Geräteverwaltung, Anmeldeverlauf, Gerät aus der Ferne abmelden
- Einladungen per Link und QR-Code, Freigabe durch Owner oder Administrator
- Rollen inklusive eigener Rollen und granularer Rechte, individuelle und zeitlich begrenzte Rechte
- **Owner-Sonderstatus:** volle Rechte, dauerhaft, nicht in der Mitgliederliste, im Protokoll nachvollziehbar
- Benutzerverwaltung: suchen, filtern, sperren, Mehrfachbearbeitung
- Profil und Einstellungen (Benachrichtigungen kommen in Phase 5)
- Mitgliedschaftsautomatik: Abschlussjahr = Schuljahr, in dem das Mitglied die 9. Klasse besucht (pro Mitglied änderbar); automatisches Ausscheiden am 31. Juli dieses Jahres, Ausweis deaktivieren, Archiv, Wiedereintritt, Verlängerung durch den Owner (siehe §5)

**Fertig, wenn:** Tests beweisen, dass jede Rolle nur sieht und ändert, was sie darf, und zwar auch bei direkten Datenbankzugriffen.

### Phase 2 – Inventar und Lager *(Konzept §7)*
- Kategorien, Lagerorte (Lager → Regal → Fach), Geräte mit allen Feldern und Fotos
- Zustände inklusive Verlauf, Ausleihen, Rückgabe, Reservierung, Mindestbestände mit Warnungen
- QR-Codes erzeugen und drucken; **QR- und Barcode-Scan per Kamera** auf allen Geräten; Mehrfachscan
- NFC: Lesen und Beschreiben von Tags (Einschränkungen siehe Abschnitt 6)
- Änderungshistorie, Inventurbericht, PDF- und Excel-Export

### Phase 3 – Aufträge, Veranstaltungen und Kalender *(Konzept §8, §15)*
- Eigene Auftragsarten, alle Auftragsfelder, Statusablauf mit Verlauf, Duplizieren
- Team zuweisen, Geräte reservieren (verknüpft mit Phase 2), Checklisten, Dateien, Fotos
- Die drei Kalender mit Tag-, Wochen-, Monats- und Jahresansicht sowie Agenda
- Termine automatisch aus Aufträgen, wiederkehrende Termine, Zu- und Absagen
- **Konfliktprüfung:** Personen-, Geräte- und Zeitüberschneidungen
- Auftragsabschluss: Bericht, Arbeitszeiten, Unterschrift, Archiv, PDF
- Kalenderexport (iCal)

### Phase 4 – Aufgaben und Teams *(Konzept §16)*
- Eigene Aufgabentypen, Erstellung manuell, aus Aufträgen und aus Vorlagen, wiederkehrend
- Zuweisung an Personen und Teams, freiwillige Übernahme, Vertretung, Übergabe
- Status, Prioritäten, Fristen, Checklisten, Kommentare, Anhänge, Zeiterfassung
- Kanban-, Listen- und Kalenderansicht, überfällige Aufgaben, Abnahme

### Phase 5 – Chat und Benachrichtigungen *(Konzept §6.1–6.3)*
- Zentraler AK-Technik-Chat, Einzel-, Gruppen-, Klassen-, Team- und Auftragschats
- Bilder, Dateien, Sprachnachrichten, Bearbeiten, Löschen, Zitieren, Suchen, Erwähnungen
- In-App- und Push-Benachrichtigungen für alle Ereignisse aus §6.3, individuell einstellbar
- Tägliche und wöchentliche Terminübersicht

### Phase 6 – Dateien und Vorlagen *(Konzept §9, §17)*
- Ordner, Teamordner, persönlicher Speicher, Schlagwörter, Favoriten, Suche
- Versionierung, Papierkorb, Freigaben (auch zeitlich begrenzt, nur lesen oder bearbeiten)
- Vorschau ohne Download, Speicherlimits und -statistik
- Vorlagenarten, Vorlagenbibliothek (gemeinsam und privat), Freigabe durch Administratoren
- Export als PDF, Word, Excel, CSV und Druck; Dateien per QR-Code öffnen

### Phase 7 – Mitarbeiterausweise *(Konzept §10)*
- Ausweis-Designs (rollenabhängig, eigenes Logo), Ausweistypen inklusive Besucherausweis
- **Sicherer QR-Code:** enthält nur eine signierte, kurzlebige Kennung; die Gültigkeit wird serverseitig geprüft
- Scan-Ansicht für Owner und Administratoren, Scanprotokoll, Sperren, Neuausstellen, Verlustmeldung
- Druckansicht und Export als Bild; Apple Wallet als eigener Schritt (siehe §5 und Abschnitt 6)

### Phase 8 – KI-Assistent *(Konzept §11, KI-Teile aus §8.6, §9.5, §17.6)*
- KI-Chat mit Text, Datei-Upload, Bildanalyse und Spracheingabe
- **Werkzeuge** für Inventar, Aufträge, Kalender, Aufgaben und Vorlagen. Jedes Werkzeug ruft dieselben serverseitigen Funktionen auf wie die Oberfläche, die KI hat also **nie mehr Rechte als der Benutzer**
- Bestätigungsablauf: Die KI schlägt Änderungen vor, der Benutzer bestätigt; kritische Aktionen brauchen eine zusätzliche Bestätigung; der Owner legt fest, welche ungefährlichen Aktionen automatisch laufen dürfen
- KI-Aktionsprotokoll, Kosten- und Nutzungslimits pro Benutzer, KI an- und ausschaltbar
- Wissensdatenbank aus Bedienungsanleitungen und Datenblättern
- Auftragsvorbereitung, Konfliktanalyse, Checklisten, Berichte und Zusammenfassungen

### Phase 9 – Statistiken und Berichte *(Konzept §14)*
- Statistiken aus echten Daten (Mitglieder, Aufträge, Inventar, Auslastung, KI-Nutzung)
- Allgemeine Statistiken für alle, personenbezogene nur mit Berechtigung
- Monats-, Jahres-, Veranstaltungs- und Inventarberichte; Export als PDF, Excel, Word und CSV; Versand per E-Mail

### Phase 10 – Owner-Systemsteuerung, Sicherheit und Datenschutz *(Konzept §12, §13)*
- Systemstatus (Server, Datenbank, Speicher, Sitzungen, API, KI), Sicherheitsdashboard
- Wartungsmodus, Notfallmodus, Systemnachrichten, Funktionen an- und ausschalten
- Backup-Verwaltung mit **regelmäßigem Wiederherstellungstest**, Export und Import der Konfiguration
- Datenschutz: eigene Daten exportieren, Löschung beantragen, Einwilligungen, Aufbewahrungsregeln
- Eigene Felder, Status, Workflows und Formulare

### Phase 11 – Telefonie *(Konzept §6.4)*
- Einzel-, Gruppen- und Videoanrufe über WLAN und mobile Daten (WebRTC)
- Anrufverlauf, Stummschalten, Lautsprecher, Erreichbarkeitsstatus, Weiterleitung
- Braucht einen Relay-Server (TURN) oder einen Dienst wie LiveKit; Einschränkungen siehe Abschnitt 6
- Kommt bewusst zuletzt, weil sie technisch am aufwendigsten ist und vom Chat (Phase 5) abhängt

---

## 5. Offene Entscheidungen (aus Konzept §20)

Diese Punkte werden **vor** der jeweiligen Phase gemeinsam entschieden, nicht stillschweigend.

| Thema | Wird gebraucht ab | Vorschlag |
|---|---|---|
| Hosting und Datenbank | Phase 0 | Supabase EU (Frankfurt) + Vercel; kostenloser Einstieg möglich, später kostenpflichtiger Tarif für Backups |
| Schuljahres- und Austrittsregeln | Phase 1 | ✅ **Entschieden (14.12.2026):** letzte Klasse ist die **9. Klasse**; Austritt immer am **31. Juli** des Abschlussjahres; Owner und Admins können das **Abschlussjahr pro Mitglied anpassen** (z. B. bei Wiederholung), zusätzlich manuelle Verlängerung durch den Owner |
| Speicherlimits | Phase 6 | ✅ **Entschieden (15.12.2026):** 50 MB pro Person (Owner/Admins unbegrenzt, pro Person änderbar), max. 10 MB pro Datei, Gesamtspeicher 1 GB (kostenloser Supabase-Tarif), Warnung ab 80 % |
| Apple Wallet | Phase 7 | Braucht ein Apple-Developer-Konto (kostenpflichtig) und ein Zertifikat zum Signieren |
| KI-Anbieter und Kosten | Phase 8 | Anbieter auswählen, Monatsbudget festlegen, Limits pro Benutzer |
| Externe Kalender | Phase 3 | Zuerst iCal-Export (einfach), später Google- oder Outlook-Anbindung |
| Telefonie-Infrastruktur | Phase 11 | Eigener TURN-Server oder Dienst wie LiveKit (laufende Kosten) |
| Bereitstellung und Updates | Phase 0 | Automatisch bei jedem Merge in `main`, Vorschau-Umgebung pro Änderung |
| Veranstaltungstechnik (Planungsrunde 17) | Phase 3 | Noch offen |

---

## 6. Bekannte technische Grenzen einer Web-App (PWA)

Damit keine falschen Erwartungen entstehen (Regel 1):

| Funktion | Android | iPhone / iPad | Windows / Browser |
|---|---|---|---|
| QR- und Barcode-Scan per Kamera | ✅ | ✅ | ✅ (mit Webcam) |
| NFC lesen und beschreiben | ✅ (Chrome) | ❌ Safari unterstützt kein Web-NFC | ❌ |
| Push-Benachrichtigungen | ✅ | ✅ wenn die App auf dem Home-Bildschirm installiert ist | ✅ |
| Anrufe im Hintergrund annehmen | ⚠️ eingeschränkt | ❌ nur mit nativer App (CallKit) | ⚠️ solange der Tab offen ist |
| Screenshot-Schutz für Ausweise | ❌ im Web nicht möglich | ❌ | ❌ |
| Apple Wallet | – | ✅ über signierte Pass-Datei | – |

**Lösung für später:** Sollten NFC auf dem iPhone, Telefonie im Hintergrund oder Screenshot-Schutz unverzichtbar werden, kann dieselbe App mit **Capacitor** in eine native iOS- und Android-App verpackt werden, ohne alles neu zu schreiben. Diese Entscheidung treffen wir vor Phase 7 bzw. Phase 11.

---

## 7. Datenschutz-Hinweis

Im AK Technik werden Daten von **Schülerinnen und Schülern** verarbeitet, teils von Minderjährigen. Vor dem echten Einsatz sollten deshalb geklärt werden:
- Abstimmung mit der Schulleitung und der oder dem Datenschutzbeauftragten der Schule
- Einwilligungen, bei unter 16-Jährigen ggf. durch die Erziehungsberechtigten
- Verzeichnis der Verarbeitungstätigkeiten und Datenschutzerklärung
- Auftragsverarbeitungsverträge mit Hosting- und KI-Anbietern
- Sparsamkeit: Die KI erhält nur die Daten, die für die jeweilige Anfrage nötig sind

---

## 8. Nächster Schritt

✅ **Phase 0 abgeschlossen (14.12.2026):** Next.js-App, Supabase-Projekt `ak-technik-center` (EU, Frankfurt), Design-Grundlagen, untere Navigation, Protokolltabellen, Tests und CI.

✅ **Phase 1a abgeschlossen (14.12.2026):**
- Anmeldung mit E-Mail und Passwort, Abmelden, Sitzungserneuerung (Proxy)
- Ersteinrichtung: Das erste Konto wird automatisch Owner (danach gesperrt)
- Registrierung nur per Einladung (einmal nutzbarer Link und QR-Code, 1–30 Tage gültig, widerrufbar); Konten ohne Einladung warten auf Freigabe
- Rollen (Owner, Administrator, Mitarbeiter, Mitglied, Ehemaliges Mitglied, Besucher sowie eigene Rollen) mit granularen Rechten; individuelle und befristete Einzelrechte
- Owner-Schutz: immer alle Rechte, nicht änderbar durch andere, nur der Owner verwaltet Administratoren
- Benutzerverwaltung: Suche, Filter, Stammdaten, Rolle, Freigeben, Sperren, Archivieren, Wiederaufnahme, Verlängerung durch den Owner
- Austrittsautomatik: täglich, Austritt am 31. Juli des Abschlussjahres (Klasse 9)
- Profil: eigene Telefonnummer mit Sichtbarkeit, Passwort ändern
- Unveränderliches Änderungsprotokoll mit Anzeige im Systembereich
- Tests: 12 Datenbanktests (`supabase/tests/rechte_test.sql`), 28 Unit-Tests, 25 Browser-Prüfungen (`tests/e2e/`)

✅ **Phase 2 abgeschlossen (14.12.2026):**
- Geräte mit allen Feldern aus §7.2 inkl. Foto (privater Speicher), 9 Zustände, Stückzahl und Mindestbestand mit Warnung
- Frei anlegbare Kategorien (12 Standardkategorien) und Lagerorte als Baum (Lager › Regal › Fach)
- Ausleihen (an Mitglieder oder externe Personen, mit Rückgabedatum und Überfälligkeit), Rückgabe mit Zustand, Reservierungen mit automatischer Konfliktprüfung in der Datenbank
- Automatische Inventarnummer (INV-00001 …) und zufällige QR-/NFC-Kennung ohne Gerätedaten; QR-Code je Gerät, Etikettenbogen zum Drucken
- Scannen per Kamera (QR und Barcode, iPhone/iPad/Android/PC), Mehrfachscan, manuelle Eingabe; NFC-Tags lesen und beschreiben (nur Android/Chrome – iPhone unterstützt Web-NFC nicht)
- Übersicht mit echten Kennzahlen (Anzahl, Wert, ausgeliehen, überfällig, defekt, vermisst, unter Mindestbestand), Suche und Filter, Archiv
- Verlauf je Gerät, Export als Excel-kompatible CSV-Datei, Druckansicht (PDF über „Drucken“)
- Tests: Datenbanktests (`supabase/tests/inventar_test.sql`), 40 Unit-Tests, 24 Browser-Prüfungen, Kamera-Scan mit simulierter Kamera

**Noch nicht in Phase 2 (bewusst verschoben):** Excel-Datei im echten .xlsx-Format und KI-Auswertungen (Phase 8/9), Kameraerkennung von Geräten ohne Code (Phase 8, KI-Bildanalyse), Verknüpfung von Reservierungen mit Aufträgen (Phase 3).

✅ **„Mein Ausweis“ vorgezogen (14.12.2026, Teil von Phase 7):**
- Eigener Menüpunkt „Ausweis“ für alle: digitaler Ausweis mit Profilfoto, Name, Rolle, Klasse, Mitgliedsnummer und Gültigkeit (31. Juli des Abschlussjahres bzw. Verlängerung; Owner dauerhaft); Ausweisart nach Rolle
- Manipulationsgeschützter QR-Code: nur eine zufällige Kennung, 90 Sekunden gültig, erneuert sich jede Minute – Screenshots verfallen; Gültigkeit wird ausschließlich serverseitig geprüft
- Ausweisprüfung für Owner/Admins (`badges.manage`): Kamera-Scan, Ergebnis gültig/ungültig mit Grund (abgelaufen, gesperrt, beendet …), Foto zum Abgleich, letzter Scan; jeder Scan wird protokolliert
- Profilfoto-Upload im Profil (privater Speicher, nur der eigene Ordner)
- Noch offen für Phase 7: Ausweis-Designs, Besucherausweise, Druckversion, Verlust melden, Missbrauchserkennung, Apple Wallet. Echter Screenshot-Schutz ist im Browser technisch nicht möglich (nur mit nativer App).

✅ **Phase 3 abgeschlossen (14.12.2026):**
- Aufträge: eigene Auftragsarten, alle Felder aus §8.2, 11 Status mit Ablaufanzeige, Prioritäten, Verantwortliche und Team mit Aufgaben, Checkliste (Team darf abhaken), Abschlussbericht mit Problemen und Arbeitszeiten, Duplizieren, Verlauf, Druck/PDF
- Geräte aus dem Inventar für Aufträge reservieren (Aufbau bis Abbau); Zeitänderungen verschieben Reservierungen mit Konfliktprüfung; Abbruch gibt Geräte frei
- Konflikterkennung: Person doppelt eingeplant, Ort doppelt belegt, reserviertes Gerät defekt oder ausgeliehen
- Genau drei Kalender (AK-Technik, Veranstaltungen, Schuljahr) mit Tag-, Wochen-, Monats- und Listenansicht, ein-/ausblendbar
- Aufträge erscheinen automatisch im Veranstaltungskalender, Auf- und Abbau im AK-Technik-Kalender
- Eigene und ganztägige Termine, Teilnehmende mit Zu-/Absage, iCal-Export
- Neue Rechte: orders.view, calendar.view, calendar.edit
- Tests: Datenbanktests (`supabase/tests/auftraege_test.sql`), 56 Unit-Tests, 20 Browser-Prüfungen
- Später: wiederkehrende Termine, Jahresansicht, Erinnerungen (Phase 5), Dateien/Fotos/Unterschriften am Auftrag (Phase 6)

🔄 **Änderung der Reihenfolge (14.12.2026):** Auf Wunsch wird **Phase 8 (KI-Assistent „AK Info“) vorgezogen** – direkt nach Phase 3. Anbieter: **Google Gemini**. Festlegungen: schwebende Sprechblase am rechten Rand (gedrückt halten = verschieben, antippen = Chat mit Mikrofon); immer nur eine Person gleichzeitig; Tageslimit 10 Anfragen pro Benutzer, Administratoren und Owner unbegrenzt; Warnung bei erreichtem Limit oder erschöpftem Google-Kontingent.

✅ **Phase 4 abgeschlossen (15.12.2026):**
- Eigene Aufgabentypen (8 Standardtypen), Aufgaben mit Priorität, Frist, Beschreibung, Auftragsbezug und Wiederholung (wöchentlich/monatlich – die nächste Aufgabe entsteht beim Erledigen)
- Zuweisung an mehrere Personen und Teams, Verantwortliche/r mit Abnahme, „Offen für Freiwillige“ mit Höchstzahl, Übergabe und Vertretung
- 8 Status laut §16.4, Fortschritt (auch automatisch über die Checkliste), Kommentare, Zeiterfassung, vollständiger Verlauf
- Kanban- und Listenansicht, Filter (meine, Freiwillige, überfällig, alle, erledigt), Suche, Hinweis auf überfällige Aufgaben, CSV-Export
- Teams mit Teamleitung; Aufgaben auf der Auftragsseite; Karte „Meine Aufgaben“ auf dem Dashboard
- AK Info kann Aufgaben auflisten und (nach Bestätigung) anlegen
- Handy: bei mehr als fünf Menüpunkten sammelt „Mehr“ die übrigen Bereiche
- Neues Recht: tasks.view (alle Mitglieder), tasks.manage zum Anlegen und Verwalten
- Tests: Datenbanktests (`supabase/tests/aufgaben_test.sql`), 74 Unit-Tests, 27 Browser-Prüfungen
- Später: Dateianhänge/Fotos (Phase 6), Erinnerungen per Benachrichtigung (Phase 5), Kalenderansicht der Aufgaben, Aufgaben aus Vorlagen (Phase 6), Aufgabenstatistiken (Phase 9)

✅ **Phase 5 abgeschlossen (15.12.2026): Chat und Benachrichtigungen**
- Zentraler AK-Technik-Chat, Einzel-, Gruppen-, Klassen-, Team- und Auftragschats; Live-Aktualisierung, Zitieren, Bearbeiten, Löschen, Dateien (max. 25 MB), Sprachnachrichten, @-Erwähnungen, Suche, Stummschalten
- Benachrichtigungen mit Einstellungen pro Art, Systemmitteilungen an alle, automatische Meldungen aus Aufgaben, Aufträgen, Terminen, Inventar und Freigaben
- **Push-Meldungen aufs Handy** (Web Push, Edge Function `push-senden`; iPhone nur nach „Zum Home-Bildschirm“)

✅ **AK Info ohne KI-Schlüssel – Befehlsmodus (15.12.2026)**
- Feste deutsche Befehle: Auftrag/Treffen aus einem Satz anlegen (Datum, Uhrzeit, Ort, Geräte mit Anzahl, Personen, „für alle“) mit Bestätigung → Kalender, Reservierung, Team, Nachricht im Chat, Erinnerungen
- Übersichten (Termine, Aufträge, Aufgaben, Erinnerungen), defekte/freie Geräte, Gerät suchen
- **Erinnerungsmenü**: automatisch 1 Woche, 1 Tag und 1 Stunde vorher, eigene Erinnerungen, Versand jede Minute
- **Wissensablage**: Anleitungen (PDF/Text) hochladen, Fundstellen in Anleitungen und Aufträgen
- **Signalpult 8.5** (Repository „88“) fernsteuern: Sounds nach Namen, Stopp, Uhr, Weiter, Tore
- Echte KI weiterhin wählbar: Gemini, Claude, OpenAI oder OpenRouter
- Spotify: noch nicht – braucht Spotify-Premium und Entwickler-Registrierung

✅ **Untere Leiste neu (15.12.2026)** – nach Vorbild der Claude-App
- 4 feste Symbole (Standard: Start, Chat, Inventar, Ausweis) + „Mehr“, pro Gerät anpassbar; gleitende Kapsel
- Gedrückt halten öffnet ein Schnellmenü (zuletzt geöffnet + Aktionen mit Recht), Wischen über die Leiste wechselt den Bereich
- Seitenwechsel mit Übergängen (React ViewTransition), reduzierte Bewegung wird respektiert

✅ **Phase 6 abgeschlossen (15.12.2026): Dateien und Vorlagen**
- Dateien: siehe Teil 1 (Ordner, Freigaben, Versionen, Papierkorb, Speichergrenzen 50 MB/Person, 10 MB/Datei)
- Vorlagen: 7 Vorlagenarten (vom Admin erweiterbar) mit Verwendung Auftrag, Checkliste, Nachricht oder Dokument
- Gemeinsame Bibliothek mit **Admin-Freigabe** (Änderungen ohne Freigaberecht gehen erneut zur Freigabe), private Vorlagen, Favoriten, Suche, Archiv
- Jede Speicherung ist eine Version; ältere Versionen wiederherstellbar
- **Auftrag aus Vorlage** (Datum + optional Uhrzeit/Titel/Ort → Auftrag mit Zeiten, Auf-/Abbau, Checkliste, Geräte; belegte Geräte werden gemeldet)
- **Vorlage aus Auftrag**, Checkliste aus Vorlage in Auftrag übernehmen, Nachrichtenvorlage in Chat senden
- Export: Drucken/PDF, Word (.doc), Text; AK Info: „Lege einen Auftrag aus Vorlage … am … an“
- Neue Rechte: templates.use (alle Mitglieder), templates.manage (Mitarbeiter, Admins), templates.approve (Admins)
- Tests: Datenbanktests (`supabase/tests/vorlagen_test.sql`), 176 Unit-Tests, 34 Browser-Prüfungen (`tests/e2e/vorlagen.e2e.cjs`)
- Später: Vorlagen per KI erstellen/verbessern (§9.5, braucht KI-Schlüssel), Excel-Export, Ausweisvorlagen (Phase 7)

✅ **Phase 7 abgeschlossen (15.12.2026): Mitarbeiterausweise**
- Karten mit Kartennummer (K-00001 …), automatisch für aktive Mitglieder; Admins sperren (mit Grund), geben frei, stellen neu aus (alte Karte sofort ungültig)
- Mitglieder melden Verlust selbst → sofort gesperrt, Verwalter informiert
- Gedruckte Karten (Scheckkarte 85,6 × 54 mm) mit festem Karten-Code, Karte als PNG in Druckqualität
- Besucherausweise: Admin stellt aus (Name, Firma, Zweck, max. 31 Tage), Link ohne Anmeldung mit wechselndem Code, druckbar
- Prüfen per App-Code, gedruckter Karte, Besucher-Link oder Nummer (K-… / AKT-…); zeigt Kontakt (nur wenn freigegeben) und Berechtigungen
- Missbrauchserkennung: gesperrte/verlorene/alte Karte vorgezeigt oder 3 ungültige Scans in 10 Min. → Warnung an die anderen Verwalter
- Scanprotokoll mit Filter und CSV-Export; Design: Titel, Untertitel, Logo, Farbe je Rolle; Live-Siegel + Schimmer als Screenshot-Schutz
- **QR-Lesbarkeit:** Jeder erzeugte QR-Code (Ausweis, Karte, Inventar, Dateien, Einladung) wird vorab mit der Scanner-Bibliothek geprüft; bei Bedarf wird ein anderes Maskenmuster gewählt (vorher ~10 % unlesbar, jetzt 0 von 150)
- Tests: `supabase/tests/ausweise_test.sql`, 182 Unit-Tests, 38 Browser-Prüfungen (`tests/e2e/ausweise-verwaltung.e2e.cjs`) inkl. Kamera-Scan
- Nicht möglich ohne Konto: Apple Wallet (braucht kostenpflichtiges Apple-Entwicklerkonto mit Zertifikat)

✅ **AK Info: eigener KI-Schlüssel als Haupt-KI (15.12.2026)**
- Die KI der früheren Chatseite (Gemini, OpenAI, Claude) läuft jetzt in AK Info; die eigenständige Chatseite wurde entfernt
- Schlüssel bleibt verschlüsselt auf dem Gerät (nie beim Server); Modell wird automatisch gewählt
- Die KI kennt Termine, Aufträge, Aufgaben, Erinnerungen, defekte Geräte und Anleitungen (nur was die Person sehen darf) und löst App-Aktionen über die festen Befehle aus (mit Bestätigung)
- Ohne Schlüssel, bei Anbieter-Fehler oder offline übernehmen automatisch die festen Befehle
- Tests: `tests/ai-device.test.ts`, 18 Browser-Prüfungen (`tests/e2e/ki-geraet.e2e.cjs`, Google nachgestellt)

**Offen: Phase 1b** – Google- und Apple-Anmeldung, Passkey, PIN-Schnellzugriff, Zwei-Faktor-Authentifizierung, Geräteverwaltung und Abmelden aus der Ferne, Anmeldung mit Benutzername, Mehrfachbearbeitung von Benutzern. Dafür werden Einstellungen bzw. Entwicklerkonten benötigt (Google Cloud, Apple Developer, ggf. eigener E-Mail-Versand).

✅ **Phase 9 (Teil 1): Statistiken und Berichte (16.12.2026)**
- Seite „Statistiken“: Zeitraum wählbar (Monat, Vormonat, Schuljahr 1.8.–31.7., Jahr, 12 Monate, eigener Zeitraum)
- Mitglieder, Aufträge (nach Art/Status, Ø Bearbeitungszeit, überfällig, Stunden), Termine, Inventar (Wert, Kategorien, Zustand, Ausleihen, Reservierungen/Auslastung, Reparaturen), Aufgaben, Nachrichten, KI-Nutzung, Monatsverlauf
- Alle Zahlen live aus der Datenbank (`stats_overview`), Rechte serverseitig: allgemeine Zahlen mit `stats.view`, Personen nur mit neuem Recht `stats.people` (Admin) oder Owner; jede Person sieht ihre eigene Aktivität
- Monats-, Jahres- und Schuljahresbericht als Druckansicht (PDF über „Drucken“), Export als CSV für Excel
- Noch offen: echte .xlsx/.docx-Dateien, Berichtsversand per E-Mail und automatischer Export (brauchen einen E-Mail-Dienst)

✅ **Phase 10 (Teil 1): Datenschutz (16.12.2026)**
- Profil → Datenschutz: eigene Daten als Datei herunterladen (Art. 15 DSGVO), Einwilligungen (Fotos, Kontakt für Auftraggeber; Owner kann weitere anlegen), Löschung beantragen/zurückziehen
- System → Datenschutz: Löschanträge prüfen (Admin-Konten nur durch den Owner), Ablehnung mit Begründung; Zustimmung anonymisiert das Konto („Gelöschtes Mitglied“), löscht Foto, private Dateien, eigene Nachrichten, KI-Gespräche und Einwilligungen und sperrt den Zugang dauerhaft
- Aufbewahrungsfristen (Owner): Scanprotokoll 6 Monate, gelesene Benachrichtigungen 3 Monate, Protokolle 2 Jahre, Ehemalige nach 2 Jahren anonymisieren; Bereinigung jede Nacht 2:17 Uhr oder von Hand; Protokolle sonst weiterhin unveränderlich

✅ **Phase 10 (Teil 2): Systemsteuerung und Sicherheit (16.12.2026)**
- System → Steuerung (Owner): Wartungsmodus und Notfallmodus (nur Owner/Admins; Notfall meldet alle Mitglieder sofort ab), Funktionen an/aus – serverseitig in `has_permission`, Owner nie betroffen; Hinweisleiste für Admins, Wartungsseite `/wartung` für alle anderen
- System: echter Systemstatus (Speicher, Datenbank, aktive Personen, Anmeldungen, Fehler, automatische Abläufe, offene Freigaben/Anträge)
- System → Sicherheit: angemeldete Geräte, Anmeldeprotokoll (eigenes, da Supabase Free keins führt), Warnungen, Rechte- und Systemänderungen, Person überall abmelden
- Profil → Meine Geräte: einzelne oder alle anderen Geräte abmelden (verlorenes Gerät, Konzept §12.7)

✅ **Phase 10 (Teil 3): Backups (16.12.2026)**
- Edge Function `backup`: Sicherung aller App-Tabellen als komprimierte JSON-Datei im privaten Speicher `backups`, danach automatische Prüfung (Datei neu lesen, Zeilen vergleichen); Fehlschlag meldet sich beim Owner
- Jede Nacht automatisch (pg_cron `ak-backup`), von Hand über System → Backups; Aufbewahrung 14 automatische und 10 manuelle Sicherungen (einstellbar)
- Download für den Owner (signierter Link), gelöschte Einträge eines Bereichs aus einer Sicherung zurückholen (vorhandene bleiben unverändert)
- Grenzen: Dateien selbst sind nicht enthalten (nur ihre Liste); Konten und Protokolle nicht wiederherstellbar; Sicherungen liegen im selben Supabase-Projekt → regelmäßig herunterladen

✅ **Phase 10 (Teil 4): Eigene Felder und Status (16.12.2026)**
- System → Eigene Felder und Status (Owner): Zusatzfelder für Geräte, Aufträge und Aufgaben (Text, Zahl, Datum, Ja/Nein, Auswahl), Prüfung der Werte in der Datenbank; Anzeige und Bearbeitung auf den Detailseiten
- Vorhandene Status von Aufträgen und Aufgaben umbenennen; eigene Zusatzstatus mit festem Grundstatus (Kalender, Erinnerungen, Statistik bleiben korrekt), automatisch entfernt, wenn sich der Grundstatus ändert
- Damit ist Phase 10 abgeschlossen

✅ **Phase 1b: Weitere Anmeldewege (16.12.2026)**
- Zwei-Faktor-Anmeldung mit Authenticator-App (TOTP), serverseitig erzwungen (`has_permission`/`is_owner` nur mit aal2, sobald ein Faktor eingerichtet ist); Code-Seite `/anmelden/code`; Zurücksetzen durch Admins (Admins/Owner nur durch den Owner)
- PIN-Bildschirmsperre nach einstellbarer Inaktivität, 5 Fehlversuche → Abmeldung
- Passkeys und Google-/Apple-Anmeldung vorbereitet: erscheinen automatisch, sobald im Supabase-Projekt eingeschaltet
- Browsertest `tests/e2e/zwei-faktor.e2e.cjs` (12 Prüfungen) mit echtem Testkonto bestanden

### E-Mail vorab freischalten (erledigt)
- Owner/Admins hinterlegen unter Benutzer → Einladungen eine E-Mail mit Vorname, Nachname, Rolle und Lehrer/Schüler (bei Schülern optional Klasse). Kein Passwort, kein Link.
- Die Person tippt auf der Anmeldeseite auf „Konto aktivieren“, gibt ihre E-Mail ein, sucht sich ein Passwort aus und ist sofort mit der hinterlegten Rolle angemeldet (keine Bestätigungs-Mail: die Datenbankfunktion activate_pre_registration legt das Konto direkt bestätigt an; „Confirm email“ bleibt für alle anderen Wege eingeschaltet).
- Name, Rolle und Klasse kommen immer aus der Freischaltung (die Datenbank ignoriert Formularangaben). Lehrer bekommen kein Austrittsjahr.
- Wer sich mit einer freigeschalteten E-Mail normal anmelden will, bekommt den Hinweis, zuerst ein Passwort festzulegen.
- Admins kann nur der Owner freischalten; die Owner-Rolle nie. Widerrufen jederzeit möglich, alles im Protokoll.
- Tests: supabase/tests/vorab_freischaltung_test.sql (11 Prüfungen), tests/e2e/vorab-freischaltung.e2e.cjs (5 Schritte).

### Pflichtangabe Klasse und unsichtbarer Owner (erledigt)
- Wer keine Klasse hat (und nicht Lehrer/in ist), muss sie nach der Anmeldung zuerst unter /profil/klasse eintragen – alle anderen Seiten sind bis dahin gesperrt. Daraus wird das Austrittsjahr berechnet. Nachträglich ändern nur über die AK-Leitung. Gilt auch für den Owner (nur als Info, er wird nie entfernt).
- Unsichtbarer Owner: Nachrichten des Owners in gemeinsamen Chats (zentral, Klasse, Team, Auftrag) sehen nur Administratoren und erwähnte Personen (@Vorname Nachname). In Einzel- und Gruppenchats sehen sie alle Mitglieder, weil der Owner sie selbst gewählt hat.
- Aufträge und Aufgaben, die der Owner anlegt, samt Terminen, Auftragschat und Kommentaren, sehen nur Administratoren und markierte Personen (Leitung, Team, Zugewiesene, Verantwortliche). Benachrichtigungen werden entsprechend gefiltert.
- Tests: supabase/tests/klasse_unsichtbar_test.sql (22 Prüfungen), tests/e2e/klasse-pflicht.e2e.cjs (6 Schritte), tests/class-check.test.ts.

### Phase 11 – Telefonie (erledigt, ohne Zusatzdienst)
- Sprach-, Video- und Gruppenanrufe (bis 6 Personen) aus Einzel-, Gruppen-, Team-, Auftrags- und Klassenchats („Anrufen“ / „Video“ im Chat-Kopf). Im AK-Chat für alle keine Anrufe.
- Technik: direkte Verbindung zwischen den Geräten (WebRTC, jeder mit jedem); Supabase vermittelt den Verbindungsaufbau über einen privaten Realtime-Kanal `call:<id>`, den nur Teilnehmende nutzen dürfen (RLS auf `realtime.messages`). Öffentliche STUN-Server, kein TURN – in Netzen mit strenger Firewall kann die Verbindung scheitern; die App zeigt dann einen Hinweis.
- Eingehende Anrufe: Fenster mit Annehmen/Ablehnen überall in der App, Klingelton und Vibration, Push-Benachrichtigung; nach 45–60 s ohne Annahme „verpasst“ mit Benachrichtigung.
- Während des Anrufs: Stumm, Kamera an/aus, Kamera wechseln, Auflegen, Dauer, Teilnehmerliste. Auflegen auch beim Schließen der Seite.
- Menüpunkt „Anrufe“: Erreichbarkeit (erreichbar / beschäftigt / nicht stören), Verlauf der letzten 50 Anrufe, laufenden Anrufen beitreten.
- Tests: supabase/tests/telefonie_test.sql (16 Prüfungen), tests/e2e/telefonie.e2e.cjs (echter Videoanruf zwischen zwei Browsern, 8 Schritte), tests/calls.test.ts.

### Untere Leiste: Anzahl der Symbole (erledigt)
- Automatisch passend zum Gerät: kleines Handy 4, großes Handy 5, Tablet 6, PC 8 Symbole (plus „Mehr“).
- In „Leiste anpassen“ kann man stattdessen selbst 3 bis 8 wählen; gilt pro Gerät. „Standard“ stellt wieder auf automatisch.
- Tests: tests/nav.test.ts, tests/bottom-nav.test.tsx, tests/e2e/leiste.e2e.cjs (6 Schritte).

### Gesamttest (Prüfprogramme)
- tests/e2e/gesamttest.e2e.cjs: besucht mit Admin, Schüler und Lehrer alle erreichbaren Seiten und Links und meldet Fehlerseiten, Abstürze, Browser-Fehler und Menüpunkte ohne Berechtigung (erster Lauf: 154 Seiten, 0 Probleme).
- tests/e2e/formulare.e2e.cjs: legt über jedes „Neu“-Formular (Gerät, Auftrag, Aufgabe, Termin, Vorlage) einen Eintrag an (alle 5 OK).

### AK Info (Befehlsmodus): Gedächtnis im Chat (erledigt)
- Innerhalb eines Chats merkt sich AK Info alle Angaben (Datum, Uhrzeit, Ort, Name, Geräte, Personen, Art). Reine Angaben („um 18 Uhr“, „Ort ist die Aula“, „Name: …“) werden mit „Notiert“ bestätigt, inkl. Liste des Bekannten und was noch fehlt.
- „Erstelle einen Auftrag aus den Infos“, „Leg das an“, „Mach daraus einen Termin“ setzen den Vorschlag aus allem Gesammelten zusammen; spätere Angaben überschreiben frühere, Geräte und Personen werden ergänzt.
- Neuer Chat oder ein angelegter Vorschlag = Gedächtnis beginnt neu.
- Tests: tests/commands.test.ts (Gedächtnis), tests/e2e/ki-gedaechtnis.e2e.cjs (Gespräch über 6 Nachrichten im echten Chat).
