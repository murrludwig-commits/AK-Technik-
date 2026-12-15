# AK TECHNIK CENTER – Vollständiges Masterkonzept – Version 1.0

- **Projektname:** AK Technik Center
- **Projektart:** Professionelle Verwaltungs- und Organisationsplattform für den AK Technik
- **Zielgruppe:** Owner, Administratoren, Mitarbeiter, Mitglieder und Besucher
- **Design:** Modernes professionelles Dashboard
- **Hauptfarben:** Mitternachtsblau und Cyan
- **Sprache:** Deutsch
- **Plattformen:** iPhone, iPad, Android-Smartphones, Windows-PC und Webbrowser

---

## 1. Projektziel

Das AK Technik Center soll eine umfassende digitale Verwaltungsplattform für den schulischen Arbeitskreis Technik werden.

Die Plattform soll sämtliche wichtigen organisatorischen, technischen und administrativen Aufgaben an einem zentralen Ort vereinen.

Es soll keine einfache Inventar-App oder gewöhnliche Mitgliederverwaltung werden, sondern ein vollständiges System mit:

- Benutzer- und Rechteverwaltung
- Inventar- und Lagerverwaltung
- Auftrags- und Veranstaltungsverwaltung
- Kalender und Terminplanung
- Aufgaben- und Teamorganisation
- Kommunikation und Telefonie
- KI-Assistent
- Vorlagen und Dokumentenverwaltung
- Mitarbeiterausweisen
- NFC-, QR- und Barcode-Funktionen
- Datei- und Cloud-Verwaltung
- Statistiken und Auswertungen
- Sicherheits- und Systemverwaltung

Alle Bereiche sollen miteinander verbunden sein.

Beispiel: Ein Administrator erstellt einen Veranstaltungsauftrag. Das System kann automatisch einen Kalendereintrag erstellen, benötigte Geräte aus dem Inventar reservieren, Aufgaben an Mitarbeiter verteilen und Checklisten vorbereiten. Die KI kann dabei unterstützen.

## 2. Benutzerrollen und Owner-System

### 2.1 Rollen

Folgende Rollen sollen vorhanden sein:

1. Owner
2. Administrator
3. Mitarbeiter
4. Mitglied
5. Ehemaliges Mitglied
6. Besucher
7. Individuell erstellbare Rollen

Rollen müssen jederzeit durch berechtigte Personen angepasst werden können.

### 2.2 Owner

Der Owner ist der dauerhafte Hauptverantwortliche des Systems.

Der Owner besitzt:

- Vollständigen Zugriff auf alle Systembereiche.
- Zugriff auf sämtliche Benutzer und Einstellungen.
- Verwaltung aller Administratoren.
- Verwaltung sämtlicher Rollen und Berechtigungen.
- Vollständige Kontrolle über die KI.
- Kontrolle über Datenbanken, Backups und Systemkonfiguration.
- Zugriff auf alle Aufträge, Dokumente und Inventargegenstände.
- Verwaltung sämtlicher Systemfunktionen.

Besonderheit: Der Owner bleibt dauerhaft im System, auch wenn seine normale Schulmitgliedschaft endet. Er soll nicht in der normalen Mitgliederliste erscheinen, behält aber seine vollständigen Owner-Rechte. Seine administrative Identität muss in den geschützten Verwaltungsbereichen und Sicherheitsprotokollen nachvollziehbar bleiben.

### 2.3 Administratoren

Administratoren erhalten die vom Owner festgelegten Verwaltungsrechte. Der Owner kann mehrere Administratoren hinzufügen und entfernen.

### 2.4 Mitgliedschaft

Mitglieder sollen automatisch während der Sommerferien nach Ablauf ihres letzten Schuljahres aus der aktiven Mitgliedschaft ausscheiden.

Das System soll:

- Schuljahr und Klasse berücksichtigen.
- Austrittsdaten berechnen.
- Mitgliedschaften automatisch beenden.
- Ausweise deaktivieren.
- Ehemalige Mitglieder archivieren.
- Wiedereintritt ermöglichen.
- Eine manuelle Verlängerung durch den Owner erlauben.

> **Entscheidung (14.12.2026):** Letzte Klasse ist die 9. Klasse. Die Mitgliedschaft endet automatisch am **31. Juli** des Abschlussjahres. Owner und Administratoren können das Abschlussjahr pro Mitglied anpassen (z. B. bei Wiederholung).

## 3. Anmeldung und Benutzerverwaltung

### 3.1 Anmeldemöglichkeiten

- E-Mail und Passwort
- Benutzername und Passwort
- Passkey
- Apple-Anmeldung
- Google-Anmeldung
- PIN-Code als zusätzliche Schnellzugriffsmöglichkeit

### 3.2 Benutzerinformationen

Vorname, Nachname, E-Mail-Adresse, Profilbild, aktuelle Klasse, aktuelles Schuljahr, Eintrittsdatum, Austrittsdatum, Telefonnummer, Mitgliedsnummer, Benutzerrolle, Aufgabenbereich, persönliche Statistiken.

### 3.3 Benutzerverwaltung

Benutzer suchen, filtern, hinzufügen, bearbeiten, deaktivieren, sperren; Rollen ändern; Berechtigungen ändern; mehrere Benutzer gleichzeitig bearbeiten; Einladungen verschicken; QR-Einladungen; Einladungslinks; manuelle Freigabe durch Owner oder Administrator.

## 4. Berechtigungsverwaltung

Es soll ein umfassendes Berechtigungssystem geben. Der Owner kann für jeden Benutzer und jede Rolle individuell festlegen, welche Bereiche zugänglich sind.

Beispiele: Inventar ansehen, Inventar bearbeiten, Aufträge erstellen, Aufträge bearbeiten, Vorlagen verwalten, Mitarbeiter verwalten, Ausweise erstellen, Statistiken ansehen, Nachrichten verwalten, KI verwenden, Einstellungen bearbeiten.

Berechtigungen sollen granular und möglichst unabhängig voneinander konfigurierbar sein. Der Owner besitzt immer vollständige Systemrechte. Alle wichtigen Rechteänderungen werden protokolliert.

## 5. Dashboard und Design

### 5.1 Designkonzept

Modernes professionelles Dashboard mit einer hochwertigen, übersichtlichen Benutzeroberfläche. Farbkonzept: Mitternachtsblau, Dunkelblau, Cyan, rollenabhängige Akzentfarben. Die Benutzeroberfläche soll professionell, modern und aufgeräumt wirken.

### 5.2 Dashboard-Inhalte

Begrüßung und Benutzerprofil, aktuelle Aufträge, nächste Veranstaltungen, Inventarübersicht, defekte Geräte, neue Nachrichten, Benachrichtigungen, anstehende Aufgaben, Mitarbeiterübersicht, Statistiken, KI-Assistent, Kalender.

### 5.3 Navigation

Kombination aus unterer Navigationsleiste und seitlicher Navigation. Die Navigation soll sich an die jeweilige Plattform anpassen.

> **Entscheidung (14.12.2026, Design-Entwurf):** Die Navigation sitzt auf allen Geräten unten – auch auf Laptop, PC und iPad. Es gibt keine seitliche Navigation.

### 5.4 Anpassungsmöglichkeiten

Individuelle Widgets, Dashboard selbst gestalten, Drag-and-drop, Schnellzugriffe, globale Suchfunktion, mehrere Dashboard-Layouts, personalisierte Startseite, Vollbildmodus.

### 5.5 Plattformen

iPhone, iPad, Android-Smartphones, Windows-PC, Webbrowser. Die Oberfläche soll auf allen Geräten responsiv und für Touch- und Mausbedienung geeignet sein.

### 5.6 Sprache und Barrierefreiheit

Sprache: Deutsch. Barrierefreiheit: große Schrift, hoher Kontrast, Screenreader-Unterstützung, Tastaturbedienung, anpassbarer Farbkontrast, Animationen reduzieren.

## 6. Kommunikation und Chat

### 6.1 Chat-System

Einzelchats, Gruppenchats, Klassenchats, Teamchats, Auftragschats, Bilder versenden, Dateien versenden, Sprachnachrichten, Nachrichten bearbeiten, löschen, zitieren, suchen.

### 6.2 Zentraler AK-Technik-Chat

Es gibt einen zentralen AK-Technik-Chat für alle Mitglieder.

### 6.3 Benachrichtigungen

Neue Nachrichten, neue Aufträge, Auftragsänderungen, Inventaränderungen, neue Mitglieder, Vorlagenänderungen, Erwähnungen, Anrufe, Systemmeldungen, Owner-Mitteilungen. Jeder Benutzer kann seine Benachrichtigungen individuell einstellen.

### 6.4 Telefonie

Einzelanrufe, Gruppenanrufe, Videoanrufe, Anrufe annehmen und ablehnen, Anrufverlauf, Mikrofon stummschalten, Lautsprecher, Hintergrundbetrieb, Erreichbarkeitsstatus, interne Anrufweiterleitung.

Telefonnummern sollen individuell sichtbar oder verborgen sein.

Technische Grundlage: App-interne Internet-Telefonie über WLAN und mobile Daten. Alternative Netzwerkverbindungen sollen geprüft werden. Eine echte Offline-Telefonie darf nur angeboten werden, wenn die dafür notwendige technische Infrastruktur vorhanden ist.

## 7. Inventar- und Lagerverwaltung

### 7.1 Kategorien

Frei konfigurierbare Kategorien, z. B. Soundtechnik, Lichttechnik, Mischpulte, Mikrofone, Lautsprecher, Kabel, Adapter, Stative, Bühnentechnik, Computer und Zubehör, Werkzeuge, Ersatzteile.

### 7.2 Geräteinformationen

Name, Foto, Hersteller, Modell, Seriennummer, Inventarnummer, Kaufdatum, Kaufpreis, aktueller Wert, Lagerort, Zustand, Beschreibung, Bedienungsanleitung, Garantieinformationen.

### 7.3 Gerätezustände

Neu, Hervorragend, Gut, Gebraucht, Beschädigt, Defekt, In Reparatur, Ausgemustert, Vermisst.

### 7.4 Lagerverwaltung

Mehrere Lagerorte, Regale und Fächer, Geräte verschieben, Bestandsübersicht, Mindestbestände, Warnungen bei niedrigem Bestand, Geräte ausleihen, zurückgeben, reservieren, Inventurberichte.

### 7.5 Scan-Funktionen

NFC, QR-Codes, Barcodes, Kameraerkennung von Geräten, Mehrfachscans. Jedes Gerät kann einen eigenen NFC-Tag oder QR-Code erhalten. Beim Scannen soll automatisch der zugehörige Inventareintrag geöffnet werden. Die Tags sollen nur sichere Kennungen enthalten. Persönliche und vertrauliche Informationen werden serverseitig geschützt.

### 7.6 Inventarberichte

Gesamtbestand, Inventarwert, defekte Geräte, vermisste Geräte, Ausleihstatistiken, Änderungshistorie, Kategorien, Lagerorte, PDF-Export, Excel-Export, KI-Auswertungen.

## 8. Auftrags- und Veranstaltungsverwaltung

### 8.1 Auftragsarten

Auftragsarten sollen individuell erstellt werden können.

### 8.2 Auftragsinformationen

Auftragsname, Beschreibung, Veranstaltungsdatum, Uhrzeit, Veranstaltungsort, Auftraggeber, verantwortlicher Mitarbeiter, Team, benötigtes Inventar, Aufbauplan, technische Anforderungen, Priorität, Status, Dateien, Fotos, Checklisten.

### 8.3 Auftragsstatus

Neu, Offen, Planung, Freigegeben, In Bearbeitung, Aufbau, Veranstaltung läuft, Abbau, Abgeschlossen, Abgebrochen, Pausiert.

### 8.4 Planung

Kalender; Tages-, Wochen- und Monatsansicht; Zeitplanung; Mitarbeiter zuweisen; Geräte reservieren; Aufgaben zuweisen; Fristen; Erinnerungen; Konflikterkennung; Aufträge duplizieren.

### 8.5 Auftragserstellung

Manuell, mit KI, aus Vorlagen.

### 8.6 KI-Unterstützung

Aufträge vorbereiten, technischen Bedarf vorschlagen, verfügbares Inventar durchsuchen, Mitarbeiter vorschlagen, Zeitpläne erstellen, Checklisten erstellen, fehlende Angaben erkennen, Aufträge zusammenfassen, Probleme erkennen, Änderungen erklären.

### 8.7 Abschluss

Abschlussberichte, verwendete Geräte, aufgetretene Probleme, Fotos vom Aufbau und Abbau, Arbeitszeiten, Bestätigungen und Unterschriften, Archivierung, PDF-Export, KI-Abschlussbericht.

## 9. Vorlagen und Dokumente

### 9.1 Vorlagenarten

Eigene Vorlagenarten sollen erstellt werden können, z. B. Auftragsvorlagen, Veranstaltungsformulare, Inventarvorlagen, Checklisten, Wartungsvorlagen, Reparaturvorlagen, Ausweisvorlagen, Protokollvorlagen, Nachrichtenvorlagen.

### 9.2 Vorlagenerstellung

Manuell erstellen, mit KI erstellen, aus vorhandenen Aufträgen erstellen, aus Dokumenten erstellen, kopieren, bearbeiten.

### 9.3 Export

PDF, Word, Excel, CSV, direkt drucken, in der App speichern.

### 9.4 Verwaltung

Kategorien, Ordner, Suche, Favoriten, Versionierung, Administratorfreigabe, gemeinsame Vorlagenbibliothek, private Vorlagen.

### 9.5 KI-Funktionen

Vorlagen erstellen, verbessern, fehlende Felder erkennen, Felder automatisch ausfüllen, übersetzen, aus Dokumenten erstellen, ähnliche Vorlagen finden, Aufträge aus Vorlagen generieren.

## 10. Mitarbeiterausweise und Identifikation

### 10.1 Ausweisdaten

QR-Code, Kartennummer, Eintrittsdatum, Ablaufdatum, Aufgabenbereich, Rolle, Schuljahr, Klasse, Profilbild, Vorname, Nachname, Mitgliedsnummer.

### 10.2 Ausweistypen

Digitaler Mitarbeiterausweis, druckbarer Ausweis, Besucherausweis, Administratorausweis, Owner-Ausweis.

### 10.3 Design

Professionelles eigenes Design, eigenes Logo, Profilfoto, rollenabhängige Designs, eigene Ausweiskarten erstellen.

### 10.4 Scannen

iPhone-Kamera, iPad-Kamera, Android-Kamera, mehrere Ausweise nacheinander scannen, manuelle Nummerneingabe.

### 10.5 Informationen beim Scannen

Name, Foto, Mitgliedschaftsstatus, Klasse, Rolle, Gültigkeit, Berechtigungen, letzter Scan, Kontaktinformationen.

### 10.6 Sicherheit

Manipulationsgeschützte QR-Kennungen, Ausweise sperren, neu ausstellen, abgelaufene Ausweise erkennen, Verlust melden, Scanprotokolle, Missbrauchserkennung, bestmöglicher Screenshot-Schutz.

QR-Codes dürfen keine vollständigen persönlichen Daten enthalten. Die Gültigkeit muss serverseitig geprüft werden.

### 10.7 Ausgabe

Direkt in der App, als Bild, drucken, Apple Wallet, sofern technisch und organisatorisch umsetzbar.

Ausweise dürfen ausschließlich durch Owner und Administratoren erstellt und verwaltet werden.

## 11. KI-Assistent

Die KI ist ein zentraler Bestandteil des AK Technik Centers.

### 11.1 Aufgaben

Inventar durchsuchen und verwalten, Aufträge erstellen und bearbeiten, Vorlagen und Dokumente erstellen, Mitarbeiterinformationen finden (soweit berechtigt), Statistiken analysieren, Fragen zum AK Technik beantworten, Checklisten erstellen, Veranstaltungen planen.

### 11.2 Kommunikation

Textchat, Spracheingabe, Sprachausgabe, Datei-Upload, Bildanalyse, Kamera, Zugriff aus verschiedenen App-Bereichen.

### 11.3 KI-Verwaltung

Eigene KI-Persönlichkeit, mehrere KI-Modelle, Modell auswählen, Gesprächsverlauf speichern, mehrere Assistenten, eigene Anweisungen, eigene Wissensdatenbank, Verbindung zu Inventar, Aufträgen und Vorlagen.

### 11.4 Automatische Aufgaben

Aufträge vorbereiten, Inventaränderungen vorschlagen, Benachrichtigungen formulieren, fehlende Informationen erkennen, Gerätebedarf berechnen, Wartung vorschlagen, Berichte erstellen, Mitarbeiterzuweisungen vorschlagen, Terminkonflikte erkennen, Änderungen zusammenfassen.

### 11.5 Änderungsrechte

Die KI soll Änderungen durchführen können: nach vorheriger Bestätigung; selbstständig bei freigegebenen, ungefährlichen Aktionen; entsprechend den Berechtigungen des Benutzers; nach Regeln des Owners.

Alle KI-Aktionen müssen protokolliert werden. Kritische Aktionen wie das Löschen wichtiger Daten oder das Ändern von Berechtigungen benötigen eine zusätzliche Bestätigung.

### 11.6 Dokumentenwissen

PDF, Word, Excel, Bilder, Textdateien, Bedienungsanleitungen, technische Datenblätter, eigene Wissensdatenbank.

### 11.7 Owner-Kontrolle

KI aktivieren und deaktivieren, Modelle verwalten, Kosten einsehen, Berechtigungen festlegen, Wissensdatenbanken verwalten, KI-Aktivitäten ansehen, Einstellungen ändern, Nutzungslimits pro Benutzer festlegen.

### 11.8 Zusätzliche Funktionen

Globale Suche, Sprachassistent, Zusammenfassungen, Bildgenerierung, Dokumentenanalyse, Erinnerungen, Fehlererkennung, Dashboard-Vorschläge.

## 12. Sicherheit und Datenschutz

### 12.1 Kontosicherheit

Zwei-Faktor-Authentifizierung, Passkeys, sichere Passwortspeicherung, automatische Sitzungsabmeldung, Bestätigung neuer Geräte, Erkennung verdächtiger Anmeldungen, Geräteverwaltung, Anmeldeverlauf.

### 12.2 Zugriffsschutz

Detaillierte Berechtigungen, rollenbasierte Zugriffe, individuelle Benutzerrechte, automatische Rechteprüfung, Owner-Sonderrechte, Protokollierung aller wichtigen Änderungen, zeitlich begrenzte Zugriffe.

### 12.3 Datenschutz

Persönliche Daten bearbeiten, eigene Daten exportieren, Kontodaten löschen lassen, Einwilligungen verwalten, Datenschutzeinstellungen, Datenaufbewahrungsregeln, Zugriff auf persönliche Daten einschränken.

### 12.4 Backups

Automatische Cloud-Backups, regelmäßige Sicherungen, manuelle Backups, Wiederherstellung einzelner Daten, komplette Systemwiederherstellung, Backup-Verlauf, verschlüsselte Backups.

### 12.5 Schutzmaßnahmen

Schutz vor unberechtigtem Zugriff, Schutz vor Manipulation, sichere Datei-Uploads, Schutz vor unerlaubten API-Zugriffen, Sicherheitsüberwachung, automatische Sicherheitswarnungen, regelmäßige Sicherheitsprüfungen.

### 12.6 Protokolle

Anmeldeprotokoll, Änderungsprotokoll, Administrationsprotokoll, KI-Aktionsprotokoll, Zugriffsprotokoll, Fehlerprotokoll, exportierbare Sicherheitsberichte.

### 12.7 Verlorene Geräte

Ein verlorenes Gerät muss aus der Ferne abgemeldet werden können. Dabei sollen aktive Sitzungen beendet und die Zugriffsberechtigungen des Geräts entzogen werden.

### 12.8 Weitere Funktionen

Wartungsmodus, Notfallmodus, Sicherheitsdashboard, automatische Sicherheitsupdates, Systemstatusseite, Notfallwiederherstellung, Sicherheitswarnungen für Administratoren.

## 13. Einstellungen und Systemverwaltung

### 13.1 Allgemeine Einstellungen

App-Einstellungen, Benutzereinstellungen, Sprache, Design, Benachrichtigungen, Datenschutz, Sicherheit, Barrierefreiheit.

### 13.2 Owner-Systemverwaltung

Zentrale Systemsteuerung mit Benutzerverwaltung, Rollenverwaltung, Berechtigungsverwaltung, Inventarverwaltung, Auftragsverwaltung, KI-Verwaltung, Kommunikationsverwaltung, globalen Systemeinstellungen.

### 13.3 Administratorverwaltung

Administratoren erhalten entsprechend ihrer Rechte Zugriff auf Benutzer, Aufträge, Inventar, Vorlagen, Nachrichten, Veranstaltungen, Statistiken, Einstellungen.

### 13.4 Systeminformationen

Serverstatus, Datenbankstatus, Speicherverbrauch, aktive Benutzer, aktive Sitzungen, Fehler und Warnungen, API-Status, KI-Nutzung.

### 13.5 Individuelle Anpassungen

Eigene Felder, Kategorien, Status, Rollen, Berechtigungen, Workflows, Formulare, Menüpunkte.

### 13.6 Verwaltungsfunktionen

Wartungsmodus aktivieren, Systemnachrichten versenden, App-Version verwalten, Funktionen aktivieren und deaktivieren, Benutzer sperren, systemweite Einstellungen, Änderungen zurücksetzen, Konfiguration exportieren und importieren.

### 13.7 Speicherung

Automatisches Speichern, manuelles Speichern, Cloud-Synchronisierung, Einstellungen pro Benutzer, pro Rolle, globale Standardeinstellungen, Änderungsverlauf.

### 13.8 Weitere Funktionen

Systemdashboard, KI-Verwaltungshilfe, automatische Systemberichte, Erweiterungsverwaltung, Integrationsverwaltung, API-Verwaltung, Systemdiagnose, Backup-Verwaltung.

## 14. Statistiken, Auswertungen und Berichte

### 14.1 Allgemeine Statistiken

Mitgliederzahlen, aktive und ehemalige Mitglieder, Auftragszahlen, Veranstaltungszahlen, Inventarübersicht, Geräteauslastung, Nachrichtenstatistiken, KI-Nutzungsstatistiken.

### 14.2 Inventarstatistiken

Gesamtwert, Anzahl der Geräte, Geräte nach Kategorien, defekte Geräte, fehlende Geräte, Reparaturhistorie, Ausleihstatistiken, Anschaffungsentwicklung.

### 14.3 Auftragsstatistiken

Abgeschlossene, offene und abgesagte Aufträge, Aufträge nach Veranstaltungstyp, Aufträge pro Mitarbeiter, durchschnittliche Bearbeitungszeit, verspätete Aufträge, Auftragsentwicklung.

### 14.4 Mitarbeiterstatistiken

Aktive Mitglieder, Aufgabenverteilung, übernommene Aufträge, Teilnahme an Veranstaltungen, individuelle Aktivitätsübersicht, Qualifikationen und Aufgabenbereiche, Mitgliedschaftsverlauf.

### 14.5 Darstellung

Balkendiagramme, Liniendiagramme, Kreisdiagramme, Tabellen, interaktive Dashboards, Vergleichsansichten, individuelle Diagramme, Zeitverläufe.

### 14.6 Berichte

Monatsberichte, Jahresberichte, Veranstaltungsberichte, Inventarberichte, Mitarbeiterberichte, Auftragsberichte, Sicherheitsberichte, KI-generierte Zusammenfassungen.

### 14.7 Export

PDF, Excel, Word, CSV, Drucken, Berichte per E-Mail, automatischer Export, individuell ausgewählte Daten.

Alle Mitglieder dürfen allgemeine Statistiken sehen. Vertrauliche personenbezogene Einzelinformationen bleiben durch Berechtigungen und Datenschutzregeln geschützt.

## 15. Kalender und Terminplanung

### 15.1 Kalenderansichten

Tagesansicht, Wochenansicht, Monatsansicht, Jahresansicht, Terminübersicht, Agenda, individuelle Ansichten.

### 15.2 Kalender

Es sollen genau diese drei zentralen Kalender eingerichtet werden:

1. Zentraler AK-Technik-Kalender
2. Veranstaltungskalender
3. Schuljahreskalender

### 15.3 Termine

Schulveranstaltungen, Technik-Aufträge, Besprechungen, Proben, Auf- und Abbauzeiten, Wartungstermine, Inventartermine, eigene Termine.

### 15.4 Terminverwaltung

Termine erstellen und bearbeiten, wiederkehrende Termine, Termine verschieben, Teilnehmer einladen, Zusagen und Absagen, Erinnerungen, Terminserien, Dateien und Notizen anhängen.

### 15.5 Konfliktprüfung

Doppelte Termine erkennen, Mitarbeiterüberschneidungen erkennen, Inventarkonflikte erkennen, zeitliche Überschneidungen anzeigen, alternative Termine vorschlagen, KI-Konfliktanalyse.

### 15.6 Verbindung mit Aufträgen

Termine automatisch aus Aufträgen übernehmen, Aufträge im Kalender erstellen, Inventarreservierungen anzeigen, Verantwortliche anzeigen, Aufgaben und Fristen anzeigen, Kalender und Aufträge synchronisieren.

### 15.7 Benachrichtigungen

Erinnerung vor Terminbeginn, Terminänderungen, neue Einladungen, Zu- und Absagen, Terminabsagen, tägliche und wöchentliche Terminübersicht, individuelle Erinnerungszeiten.

### 15.8 Weitere Funktionen

KI-Terminplanung, Kalenderexport, Kalenderimport, Druckansicht, Farben und Kategorien, Kalenderfreigaben, externe Kalenderintegration, Kalendersuche.

## 16. Aufgaben und Teamorganisation

### 16.1 Aufgabentypen

Eigene Aufgabentypen sollen frei erstellt und verwaltet werden können.

### 16.2 Aufgabenerstellung

Manuell, durch KI, aus Aufträgen, aus Vorlagen, aus Veranstaltungen, wiederkehrende Aufgaben, per Schnellzugriff.

### 16.3 Aufgabenverteilung

Einzelne oder mehrere Mitarbeiter zuweisen, Teams zuweisen, Freiwillige können Aufgaben übernehmen, automatische Zuweisung, KI schlägt Verantwortliche vor, Owner weist Aufgaben zu.

### 16.4 Status

Neu, Offen, Angenommen, In Bearbeitung, Wartet auf Rückmeldung, Pausiert, Erledigt, Abgebrochen.

### 16.5 Aufgabenfunktionen

Prioritäten, Fristen, Checklisten, Kommentare, Dateianhänge, Fotos, Fortschrittsanzeige, Zeiterfassung, Erinnerungen.

### 16.6 Teamarbeit

Teamübersicht, gemeinsame Aufgabenlisten, Aufgaben kommentieren, Aufgaben teilen, Teamchat, Aufgabenverlauf, Vertretungen, Aufgabenübergabe.

### 16.7 Kontrolle

Überfällige Aufgaben erkennen, Fortschritt überwachen, Erledigung bestätigen, Abnahme durch Verantwortliche, Änderungsprotokoll, Owner-Übersicht, automatische Erinnerungen.

### 16.8 Zusätzliche Funktionen

KI-Aufgabenplanung, KI-Priorisierung, automatische Aufgabenberichte, Aufgabenstatistiken, Kanban-Ansicht, Listenansicht, Kalenderansicht, Aufgabenexport.

## 17. Dateien, Dokumente und Cloud-Speicher

### 17.1 Unterstützte Dateiformate

PDF, Word, Excel, PowerPoint, Bilder, Videos, Audioaufnahmen, ZIP-Dateien, Textdateien, technische Datenblätter, Bedienungsanleitungen.

### 17.2 Speicherung

Interner Cloud-Speicher, Ordner und Unterordner, Dateien an Aufträge, Inventargegenstände und Veranstaltungen hängen, persönlicher Speicher, gemeinsame Teamordner.

### 17.3 Dateifunktionen

Hochladen, Herunterladen, Vorschau, Bearbeiten, Umbenennen, Verschieben, Kopieren, Versionierung, Papierkorb, Wiederherstellung.

### 17.4 Organisation

Eigene Ordner, Kategorien, Schlagwörter, Favoriten, Suchfunktion, Filter, Sortierung, automatische KI-Organisation.

### 17.5 Freigaben

Mit einzelnen Mitgliedern, Teams oder Administratoren teilen, zeitlich begrenzte Freigaben, Nur-Lese-Zugriff, Bearbeitungsrechte, Freigaben widerrufen.

### 17.6 KI-Dateifunktionen

Dokumente zusammenfassen, Dateien durchsuchen, Inhalte analysieren, Informationen extrahieren, Dokumente vergleichen, Dateien automatisch kategorisieren, technische Datenblätter erklären, Dokumente erstellen.

### 17.7 Speicherverwaltung

Speicherverbrauch anzeigen, Speicherlimits festlegen, Speicher pro Benutzer und pro Team, automatische Speicherwarnungen, Dateigrößenbegrenzung, Speicherstatistiken, Owner-Speicherverwaltung.

### 17.8 Weitere Funktionen

Dokumentenvorschau ohne Download, Drucken, Offline-Verfügbarkeit, automatische Synchronisierung, Dateiänderungsverlauf, digitale Unterschriften, Dateien per QR-Code öffnen, Dateien per NFC aufrufen.

## 18. Technische Grundanforderungen

Die Plattform muss modular aufgebaut werden. Jeder Hauptbereich soll als eigenständiges Modul entwickelt werden können. Trotzdem müssen alle Module miteinander kommunizieren.

### 18.1 Zentrale Architektur

Frontend für alle Plattformen, Backend, Cloud-Datenbank, Authentifizierungssystem, Berechtigungssystem, Datei- und Speicherverwaltung, KI-Schnittstelle, Benachrichtigungssystem, Protokollierung, Backup-System, API-Schnittstellen.

### 18.2 Synchronisierung

Alle wichtigen Daten sollen automatisch zwischen den angemeldeten Geräten synchronisiert werden, z. B. Inventaränderungen, Auftragsänderungen, Nachrichten, Termine, Aufgaben, Benutzerinformationen, Einstellungen, Dokumente.

### 18.3 Plattformübergreifende Bedienung

Die Anwendung soll auf Smartphones, Tablets und Computern funktionieren. Die Bedienoberfläche muss jeweils für Bildschirmgröße und Eingabemethode angepasst werden.

### 18.4 Zuverlässigkeit

Fehlerbehandlung, wiederholbare Synchronisierung, Datenbanktransaktionen, Sicherung vor Datenverlust, Protokollierung kritischer Vorgänge, Systemüberwachung, Wiederherstellung nach Ausfällen.

## 19. Wichtige technische und organisatorische Regeln

1. Keine Demo-Funktionen als angeblich fertige Produktivfunktionen ausgeben.
2. Keine Buttons ohne tatsächliche Funktion.
3. Keine erfundenen Daten oder Statistiken.
4. Alle Daten müssen dauerhaft gespeichert werden.
5. Alle wichtigen Änderungen müssen nachvollziehbar sein.
6. Berechtigungen müssen serverseitig überprüft werden.
7. KI-Aktionen müssen den Berechtigungen des Benutzers entsprechen.
8. Sensible Daten müssen geschützt und verschlüsselt übertragen und gespeichert werden.
9. Benutzer müssen ihre persönlichen Daten entsprechend den geltenden Regeln verwalten können.
10. Backups müssen regelmäßig geprüft und wiederherstellbar sein.
11. Die Anwendung muss auch bei vielen Benutzern stabil funktionieren.
12. Änderungen dürfen keine anderen Module unbeabsichtigt beschädigen.
13. Jede wichtige Funktion muss getestet werden.
14. Der Owner muss die vollständige Kontrolle über die Systemkonfiguration behalten.
15. Externe Dienste und Integrationen müssen transparent konfigurierbar sein.

## 20. Noch offene Planungsbereiche

Die folgenden Punkte sind noch nicht vollständig festgelegt und dürfen nicht einfach als bereits beschlossen behandelt werden:

- Detaillierte Gestaltung der Veranstaltungstechnik (Planungsrunde 17).
- Konkrete technische Geräte- und Anschlussplanung.
- Exakte Datenbank- und Hosting-Auswahl.
- Konkrete KI-Anbieter und Modellkosten.
- Konkrete Speicherlimits. ✅ *Entschieden (15.12.2026): 50 MB pro Person (Owner/Admins unbegrenzt, vom Owner pro Person änderbar), höchstens 10 MB pro Datei; Gesamtspeicher im kostenlosen Supabase-Tarif 1 GB, Warnung ab 80 %.*
- Genaue Schuljahres- und Austrittsregeln.
- Technische Umsetzung der Apple-Wallet-Ausweise.
- Externe Kalender- und Systemintegrationen.
- Konkrete Bereitstellungs- und Update-Strategie.

Diese Bereiche sollen später ergänzt werden.

> **Stand 14.12.2026:** Als technische Grundlage wurde **Next.js + Supabase** gewählt (Web-App/PWA). Hosting-Details siehe `docs/FAHRPLAN.md`.

## 21. Entwicklungsziel

Das Endprodukt soll eine professionelle, stabile und vollständig funktionsfähige Verwaltungsplattform sein. Die Anwendung soll nicht nur gut aussehen, sondern alle Funktionen zuverlässig miteinander verbinden.

Das AK Technik Center soll langfristig als zentrale digitale Plattform für die Organisation, Verwaltung und Durchführung der AK-Technik-Arbeit dienen.

**Oberstes Ziel:** Eine zentrale Plattform, mit der der gesamte AK Technik organisiert, verwaltet und technisch unterstützt werden kann.
