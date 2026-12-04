# Willy Pally – Spezifikation & Umsetzungsplan

Stand: 04.12.2026 · Zielgruppe: Claude Code (Umsetzung) und Jonas (Abnahme)

---

## 1. Ziel und Abgrenzung

Willy Pally ist eine lokale Web-Oberfläche für Steeldarts, die beliebig viele Spieler an einem Board
erlaubt. Die Pfeilerkennung bleibt bei Autodarts. Willy Pally übernimmt Spiellogik, Darstellung, Ton,
Korrekturen, Spielerverwaltung und Statistik.

**Nicht-Ziele (für Version 1):**
- Eigene Pfeilerkennung (Computer Vision).
- Online-Spiel gegen andere Boards.
- Vollständiger Offline-Betrieb des Gesamtsystems: Autodarts und darts-caller brauchen weiterhin
  Internet und einen Autodarts-Account. **Willy Pally selbst** lädt aber nichts aus dem Netz.

---

## 2. Gesamtarchitektur

```
 3 Kameras ─► Autodarts Desktop-Client (Board Manager, localhost:3180)
                     │   (Dummy-Spiel „Count Up“, 1 Spieler, auf play.autodarts.io)
                     ▼
              darts-caller (Peschi90), WebSocket :8079, lokale Wiedergabe aus
                     │
                     ▼
 ┌──────────────── apps/server (Node, :4410) ────────────────┐
 │  Source-Adapter ─► Normalizer ─► GameService (Engine)     │
 │  (darts-caller | simulator | manual)        │             │
 │  ConnectionMonitor            EventStore (SQLite)         │
 │  TTS-Service (Piper + Cache)  Stats-Projektion            │
 └──────────────────────┬────────────────────────────────────┘
                        │ eigener WebSocket + REST
                        ▼
              apps/web (React) – Browser/Tablet/TV
```

**Warum ein eigener Server statt Browser direkt an darts-caller?**
- darts-caller nutzt standardmäßig `wss://` mit selbstsigniertem Zertifikat. Ein Node-Prozess kann das
  lokal problemlos annehmen, ein Browser nicht ohne manuelles Zertifikats-Vertrauen.
- Die Daten liegen in einer SQLite-Datei auf der Platte statt im Browser-Speicher. Das ist robust gegen
  Browser-Wechsel, Cache-Löschen und App-Updates.
- Das Spiel überlebt einen Browser-Reload, und mehrere Bildschirme (TV + Tablet) zeigen denselben Stand.
- Die Sprachausgabe (Piper) läuft serverseitig.

### Bekanntes über darts-caller (Peschi90), Stand Recherche

| Punkt | Stand |
|---|---|
| Start | Release-Binary (Windows/Linux). Start aus dem Quellcode laut README nicht mehr unterstützt. |
| Login | OAuth-Device-Flow, Token in `~/.config/darts-caller/tokens.json`. Die README listet `-U/-P` trotzdem noch als Pflicht → in Phase 0 klären. |
| Board | `-B <BOARD_ID>` Pflicht, `-M <media_path>` Pflicht (absoluter Pfad außerhalb des Caller-Ordners). |
| WebSocket | Port `-HP`, Standard `8079`; standardmäßig `wss://`, mit `-WEBDH 1` `ws://`. |
| Stumm | `-LPB 0` (keine lokale Wiedergabe). Außerdem `-PCC 0`, `-CCP 0` setzen. |
| Event-Format | Beispiele in `broadcast-examples.dat` im Repo. **Feldnamen sind noch nicht verifiziert** → Phase 0. |

Empfohlener Startbefehl (in Phase 0 bestätigen):
```
darts-caller.exe -B <BOARD_ID> -M D:\darts-caller\media -HP 8079 -WEBDH 1 -LPB 0 -PCC 0 -CCP 0
```
`-WEBDH 1` ist hier vertretbar, weil die Verbindung nur auf localhost läuft. Der Adapter muss trotzdem
beide Varianten (`ws`/`wss`) können.

---

## 3. Funktionsumfang

Priorität: **M** = Muss (v1), **S** = Soll (v1, wenn Zeit), **K** = Kann (später).

### 3.1 Verbindungsstatus (M)
- Statusanzeige oben rechts mit drei Zuständen:
  - **Grün „Erkennung bereit“:** darts-caller-WebSocket verbunden **und** Board Manager erreichbar.
  - **Gelb „Eingeschränkt“:** WebSocket verbunden, aber seit X Minuten keine Nachricht, oder Board Manager nicht erreichbar.
  - **Rot „Keine Verbindung“.**
- Ein Klick auf den Status öffnet ein Detail-Panel: jede Komponente einzeln, letzte Nachricht (Zeit + Typ),
  Reconnect-Button, Hinweistext („darts-caller starten“, „Dummy-Spiel auf play.autodarts.io starten“).
- **„Spiel starten“ ist deaktiviert, solange der Status nicht grün ist** (mit Begründung als Tooltip).
- Bricht die Verbindung während eines Spiels ab: deutliches Banner, das Spiel pausiert, Korrekturen und
  manuelle Eingabe bleiben möglich. Automatischer Reconnect mit Backoff (1 s → 30 s).
- Das Ende des Dummy-Spiels erkennen (falls darts-caller das meldet) → Hinweis „Dummy-Spiel neu starten“.
- Entwickler-Modus (`WP_SOURCE=simulator`): Simulator zählt als grün, damit ohne Board entwickelt werden kann.

### 3.2 Spielerverwaltung (M)
- Spieler anlegen, umbenennen, archivieren (nie hart löschen; Statistik bleibt).
- Pro Spieler: Anzeigename, **Ansagename** (Aussprache für die Sprachausgabe), Farbe, optional Einlaufsound (S).
- Spielauswahl: zuletzt genutzte Spieler oben, Suche, Mehrfachauswahl, Reihenfolge per Drag & Drop,
  „Zufällig mischen“.
- Gast-Spieler ohne Speicherung (S).

### 3.3 Spiel-Setup X01 (M)
| Einstellung | Optionen |
|---|---|
| Startpunkte | 301, 501, 701, frei wählbar |
| In | Straight In, Double In, Master In |
| Out | Single Out, Double Out, Master Out |
| Format | Legs „First to N“, optional Sets „First to N“ |
| Nach dem Sieger | **Weiterspielen bis Platzierung** (Platz 2, 3 … ausspielen) oder Leg sofort beenden |
| Rundenlimit | aus / N Runden, danach gewinnt der niedrigste Rest (S) |
| Startreihenfolge | fest, zufällig, Verlierer beginnt, rotierend pro Leg |
| Handicap | eigene Startpunktzahl pro Spieler (S) |
| Teams | 2+ Teams, die abwechselnd werfen (K) |

- Die letzten Setups als Vorlagen speichern, „Nochmal mit gleichen Einstellungen“.

### 3.4 Spielablauf und Engine-Regeln (M)
- **Engine-gesteuerter Dart-Zähler:** Die Engine zählt selbst Dart 1–3 pro Aufnahme. Jeder eingehende Dart
  gehört dem aktuellen Spieler, egal welche Dart-Nummer Autodarts meldet.
- **Aufnahme endet** bei: 3 Darts, Bust, Checkout oder manuell „Aufnahme beenden“.
- **Spielerwechsel** erst bei „Board geleert“ (Takeout-Event) **oder** per Button „Nächster Spieler“.
  Bis dahin werden weitere Darts in einem Puffer gehalten und als Warnung markiert
  („4. Dart erkannt – Takeout fehlt?“), nicht gewertet.
- Optional: automatischer Wechsel nach X Sekunden ohne Takeout (Einstellung, Standard aus).
- Bust nach Out-Regel (Rest < 0, Rest = 1 bei Double/Master Out, Rest 0 ohne gültiges Finish).
  Die Punkte der Aufnahme werden verworfen.
- Double/Master In: Punkte zählen erst ab dem gültigen Eröffnungsdart.
- Leg-Ende, Satz-Ende, Match-Ende, Platzierungen. Bei „Weiterspielen“ scheiden fertige Spieler aus der
  Rotation aus.

### 3.5 Checkout-Anzeige oben (M)
- Oben eine Leiste mit **drei Slots**: geworfene Darts werden gefüllt angezeigt, noch nötige als Vorschlag
  (gestrichelt), z. B. `S20 · T15 · D8`.
- Nach jedem Dart wird **neu berechnet** mit dem tatsächlichen Wurf und den verbleibenden Darts.
- Anzeige nur, wenn ein Finish mit den restlichen Darts möglich ist. Sonst optional ein **Setup-Vorschlag**
  (S), z. B. „T20 → Rest 32 (D16)“.
- Algorithmus: alle Kombinationen aus den 62 Wurfergebnissen (S1–S20, D1–D20, T1–T20, 25, Bull) mit
  höchstens k Darts, der letzte Dart erfüllt die Out-Regel. Ranking:
  1. wenigste Darts,
  2. Zieldoppel aus einer konfigurierbaren Präferenzliste (Standard: D20, D16, D8, D18, D12, D10, D4 …),
  3. Bull nur, wenn nötig,
  4. Setup-Darts auf große Segmente (T20/T19) bevorzugt.
- Tabelle für alle Reste ≤ 180 beim Start vorberechnen. Unit-Tests gegen bekannte Finishes
  (170 = T20 T20 Bull; 169/168/166/165/163/162/159 bei Double Out nicht möglich).

### 3.6 Dartscheibe (M)
- SVG-Scheibe, **programmatisch erzeugt** (keine Bilddatei). Segmentreihenfolge im Uhrzeigersinn ab oben:
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5.
  Radien nach Turniermaß (Bull 6,35 mm, Single Bull 15,9 mm, Triple 99–107 mm, Double 162–170 mm).
- Ein Treffer markiert **das getroffene Segment-Feld** (z. B. nur den T20-Ring-Abschnitt) in der
  Markierungsfarbe, mit kurzer Puls-Animation (≤ 300 ms). Die Darts der aktuellen Aufnahme bleiben als
  nummerierte Marker 1–3 sichtbar, bis die Aufnahme endet.
- Liefert die Quelle Koordinaten (in Phase 0 prüfen), wird der Marker exakt gesetzt, sonst im
  Segmentschwerpunkt.
- Miss: Animation außerhalb des Doppelrings plus eigener Sound.
- **Die Scheibe ist auch Eingabegerät:** Ein Klick auf ein Feld setzt bzw. korrigiert einen Dart (siehe 3.7).

### 3.7 Korrekturen (M)
Alles direkt in Willy Pally, nie im Autodarts-Fenster:
- **Dart ändern:** Klick auf einen Dart-Slot → Auswahl per Scheibe oder Raster (S/D/T × 1–20, 25, Bull, Miss).
- **Dart hinzufügen:** für Bounce-outs oder nicht erkannte Darts.
- **Dart entfernen:** bei Phantomerkennung.
- **Aufnahme beenden / Nächster Spieler:** wenn der Takeout nicht erkannt wird.
- **Rückgängig (mehrstufig)** über das Event-Log, auch über Spielergrenzen hinweg.
- **Verlauf:** Liste aller Aufnahmen des Legs, jede Aufnahme nachträglich editierbar. Die Engine rechnet
  ab dort neu (Event-Sourcing).
- **Board zurücksetzen:** Button, der nur den **Zustand von Willy Pally** zurücksetzt (Wurf-Puffer, überzählige
  Darts, Takeout-Status der laufenden Aufnahme). Autodarts und der Board Manager bleiben unberührt; ein
  Endpunkt am Board Manager ist dafür nicht nötig.
- Korrigierte Darts werden markiert (`source: manual`) und fließen getrennt in eine Erkennungs-Statistik
  (S: „Autodarts lag heute bei X % richtig“).
- Tastenkürzel: `Z` Undo, `N` nächster Spieler, `1/2/3` Dart-Slot bearbeiten, `Esc` schließen.

### 3.8 Ton (M)
- Sound-Ereignisse: Treffer (je nach S/D/T verschieden), Miss, Bust, 100+, 140+, 180, Checkout,
  Leg gewonnen, Match gewonnen, Spielerwechsel.
- Sound-Packs als Ordner `data/sounds/<pack>/` mit `manifest.json` (Ereignis → Datei(en), bei mehreren
  Dateien zufällige Auswahl). Eigene Dateien reinlegen genügt. Eine Standard-Pack wird mit der Web Audio
  API synthetisiert, damit die App ohne Dateien sofort Ton hat.
- Lautstärke pro Kategorie (Effekte, Sprecher, Musik), global stumm, Ducking: Effekte leiser, während der
  Sprecher redet.
- Einlaufsound pro Spieler beim ersten Wurf eines Legs (S).

### 3.9 Deutscher Sprecher (M)
- Ansagen (in den Einstellungen einzeln abschaltbar):
  - Nach der Aufnahme: geworfene Punkte („Hundertvierzig!“, „Hundertachtzig!“ mit Effekt).
  - Rest: „Jonas, du brauchst zweiunddreißig.“ (Formulierung als Vorlage editierbar).
  - Bust: „Überworfen!“ · Checkout: „Spiel!“ / „Leg und Match, Jonas!“.
  - Optional jeder einzelne Dart („Triple zwanzig“).
- **Engine: Piper TTS mit der deutschen Stimme Thorsten** (`de_DE-thorsten-medium` oder `-high`),
  läuft lokal als Unterprozess, Modelldatei liegt in `data/tts/`. Datensatz CC0.
- **Cache:** generierte WAVs liegen unter `data/tts-cache/<hash>.wav`. Beim ersten Start im Hintergrund
  vorgenerieren: alle Aufnahmen 0–180, alle Reste 2–501 mit Vorlage, Standardansagen.
  Ansagen mit Spielernamen werden beim Anlegen des Spielers erzeugt.
- Zahlen werden **im Code** in deutsche Wörter umgewandelt (eigene Funktion mit Tests), nicht dem
  Phonemizer überlassen.
- Fallback, wenn Piper fehlt: Web Speech API mit einer installierten deutschen Systemstimme.
- Die Sprachausgabe von darts-caller bleibt aus (`-LPB 0`), weil sie den Stand des Dummy-Spiels ansagen würde.

### 3.10 Einstellungen (M)
- Darstellung: Markierungsfarbe, Markierungsstil (Fläche / Umriss / Puls), Marker an/aus, Theme
  (dunkel/hell), Schriftgröße für Abstand zum Board (TV-Modus).
- Ton: Lautstärken, Sound-Pack, Sprecher an/aus, Sprechtempo, welche Ansagen, Ansage-Vorlagen.
- Spiel: Standard-Setup, Bevorzugte Doppel für Checkouts, Auto-Wechsel ohne Takeout.
- Verbindung: darts-caller-URL/Port, ws/wss, Board-Manager-URL.
- Daten: Speicherort anzeigen, Backup jetzt, Export (JSON), Import, Liste der Backups mit Wiederherstellen.

### 3.11 Statistiken (M, Ausbaustufen S)
Pro Spieler, gesamt und pro Zeitraum:
- 3-Dart-Average, First-9-Average, Checkout-Quote, höchstes Finish, höchste Aufnahme.
- Anzahl 180 / 140+ / 100+, beste Legs (wenigste Darts), Legs/Matches gewonnen.
- Doppelquote pro Doppelfeld (S), Heatmap auf der Scheibe (S), Verlauf als Liniendiagramm (S),
  direkter Vergleich zweier Spieler (K).
- Match-Historie mit Detailansicht und Aufnahme-für-Aufnahme-Wiedergabe (S).
- **Alle Statistiken werden aus der Tabelle `darts` berechnet.** Neue Kennzahlen gelten so rückwirkend
  für alte Spiele.

### 3.12 Weitere Features (Vorschläge)
| Feature | Prio | Nutzen |
|---|---|---|
| Spiel fortsetzen nach Absturz/Neustart | M | Event-Log macht es fast kostenlos |
| TV-/Kiosk-Modus (Vollbild, große Zahlen) | S | Lesbar aus 2,37 m Abwurfabstand |
| Zweitbildschirm / Handy als Fernbedienung im LAN | S | Korrekturen vom Handy aus, Board-Screen bleibt sauber |
| Aufnahmeverlauf am Rand („letzte 5 Aufnahmen“) | S | Schnelles Erkennen von Fehlern |
| Weitere Spielmodi: Cricket, Around the Clock, Shanghai, Killer, Halve-It, Bob's 27 | K | Party-Abende |
| Erkennungsqualität-Statistik | S | Zeigt, wann Kalibrierung nötig ist |
| Direkter Board-Manager-Adapter (ohne darts-caller/Dummy-Spiel) | K | Weniger Teile, falls Phase 0 eine lokale API zeigt |

---

## 4. Darstellung / UI-Design

**Leitlinie:** ruhig, dunkel, sportlich, eng an Autodarts angelehnt. Kein „KI-Look“.

- **Verboten:** Verlaufs-Blobs, Glassmorphism, Emojis in der UI, zehn Akzentfarben, generische
  Dashboard-Karten mit Schatten-Overkill.
- **Farben (Design-Tokens):** Hintergrund sehr dunkles Blaugrau, zwei Flächenstufen, **ein** Akzent
  (kräftiges Blau für aktive Elemente), Markierungsgelb (einstellbar), Rot nur für Bust/Fehler,
  Grün nur für Checkout/Verbindung.
- **Typografie:** lokal gebündelte Schriften (`@fontsource`). Eine schmale Display-Schrift für Punkte
  (z. B. Barlow Condensed), Inter für Text, durchgehend `tabular-nums`.
- **Bewegung:** 150–300 ms, nur mit Bedeutung (Treffer, Spielerwechsel, Checkout). `prefers-reduced-motion`
  respektieren.
- **Logo/Name:** Schriftzug „Willy Pally“ oben links, schlicht, Wortmarke statt Icon.
- Falls in Claude Code verfügbar: Skill `frontend-design` vor dem UI-Bau laden.

### Layout Spielbildschirm (Querformat, ab 1280 px)
```
┌──────────────────────────────────────────────────────────────────────┐
│ Willy Pally          [ S20 ]  [ T15 ]  [ D8 ]        ● Erkennung bereit │  ← Checkout-Leiste
├───────────────────────┬──────────────────────────────────────────────┤
│ Spielerliste           │                                              │
│ ▶ JONAS     141  Ø 54  │        Aktiver Spieler: JONAS                │
│   Lisa      267  Ø 41  │              141                             │
│   Tom       301  Ø 38  │    [ T20 ] [  –  ] [  –  ]    Summe 60        │
│   … (scrollt, aktiver  │                                              │
│     Spieler bleibt      │           (SVG-Dartscheibe)                  │
│     sichtbar)           │                                              │
│                         │ [Rückgängig] [Dart +] [Nächster Spieler]    │
└───────────────────────┴──────────────────────────────────────────────┘
```
- Bis ca. 8 Spieler: Karten mit Rest, Average und letzter Aufnahme. Ab 9 Spielern automatisch kompakte
  Zeilen. Der aktive Spieler wird immer in den sichtbaren Bereich gescrollt. „Als Nächstes: Lisa“ wird
  angezeigt.
- Hochformat/Tablet: Scheibe unten, Spielerliste als horizontale Leiste.

### Weitere Bildschirme
Start (Spieler wählen + Setup), Einstellungen, Spieler, Statistiken, Historie, Verbindungsdetails.

---

## 5. Datenmodell

### Wurf-Darstellung (Engine)
```ts
type Ring = 'S' | 'D' | 'T' | 'SB' | 'DB' | 'MISS';   // SB = 25, DB = Bull 50
interface Segment { sector: 0 | 1 | … | 20 | 25; ring: Ring }   // Label: "T20", "D8", "25", "BULL", "MISS"
interface DartInput { segment: Segment; source: 'autodarts' | 'manual' | 'simulator';
                      coords?: { x: number; y: number }; raw?: unknown; receivedAt: string }
```

### Events (Event-Log pro Match)
Gespeichert werden nur **Eingangs-Ereignisse** (Stand Phase 1, siehe `docs/engine.md`):
`MatchCreated`, `DartThrown`, `DartAdded`, `DartCorrected`, `DartRemoved`, `BoardCleared`,
`TurnEnded(reason: 'manual'|'timeout')`, `Undo(targetSeq)`, `MatchAborted`.

Alles, was die Regeln daraus ableiten (Aufnahme-Ende durch drei Darts/Bust/Checkout, `LegStarted`,
`PlayerFinished`, `LegWon`, `SetWon`, `MatchEnded`), berechnet `reduce` bei jedem Aufruf neu und liefert es in
`MatchState.derived`. So kann eine korrigierte Aufnahme alle Folgeergebnisse ändern, ohne dass abgeleitete
Ereignisse im Log veralten.

### SQLite-Tabellen
| Tabelle | Inhalt |
|---|---|
| `meta` | `schema_version`, App-Version des letzten Starts |
| `players` | id (UUID), name, call_name, color, walkon_sound, created_at, archived_at |
| `settings` | key, value_json, updated_at (siehe Update-Sicherheit) |
| `game_templates` | gespeicherte Setups |
| `matches` | id, mode, config_json, status, started_at, ended_at, app_version |
| `match_players` | match_id, player_id, seat, team_id, final_rank |
| `match_events` | match_id, seq, type, payload_json, created_at (append-only) |
| `darts` | Projektion für Statistik: match/leg/set, player, turn_no, dart_no, sector, ring, points, counted, remaining_before, source, was_corrected, created_at |
| `source_log` | rohe darts-caller-Nachrichten der letzten 14 Tage (Debug) |

`darts` lässt sich jederzeit aus `match_events` neu aufbauen (`pnpm db:rebuild-projections`).

---

## 6. Update-Sicherheit des Speichers (M)

1. **Speicherort außerhalb des Programmordners:** Windows `%APPDATA%\WillyPally\`, Linux
   `~/.local/share/willy-pally/`. Per `WP_DATA_DIR` überschreibbar. Darin: `willy.db`, `backups/`,
   `sounds/`, `tts/`, `tts-cache/`, `logs/`.
2. **Migrationen:** nummerierte SQL-Dateien, nur vorwärts, in einer Transaktion. Die Tabelle
   `meta.schema_version` hält den Stand. Bestehende Migrationen sind tabu (CI-Check: Hash-Liste in
   `migrations/checksums.json`).
3. **Backup vor jeder Migration** und täglich beim ersten Start (SQLite `VACUUM INTO`), die letzten 30
   behalten.
4. **Einstellungen:** jeder Schlüssel einzeln mit zod-Schema und Default. Unbekannte Schlüssel bleiben
   erhalten, fehlende bekommen den Default. Kein „Settings-Objekt ersetzen“.
5. **Neuere DB als App** (Downgrade): App startet nur lesend und zeigt einen Hinweis, statt Daten zu
   verändern.
6. **Export/Import:** vollständiger JSON-Export (Spieler, Einstellungen, Matches inkl. Events) mit
   Versionsfeld. Import fügt hinzu und überschreibt nie still.
7. **Test:** Ein Migrationstest legt eine DB mit dem Stand von v1 an, führt alle Migrationen aus und
   prüft, dass Spieler, Einstellungen und Statistiken unverändert sind.

---

## 7. Server-Schnittstellen

**Source-Adapter-Interface**
```ts
interface ThrowSource {
  start(): Promise<void>; stop(): Promise<void>;
  on(e: 'dart', cb: (d: DartInput) => void): void;
  on(e: 'board-cleared' | 'source-game-ended', cb: () => void): void;
  status(): SourceStatus;   // connected, lastMessageAt, detail
}
```
Implementierungen: `DartsCallerSource` (v1), `SimulatorSource` (Entwicklung/E2E: Tastatur, Zufall,
Abspielen aufgezeichneter Fixtures), `ManualSource` (UI-Eingabe), später `BoardManagerSource`.

**Web ↔ Server:** Ein WebSocket `/ws`. Server → Web sendet `state` (vollständiger Snapshot bei Verbindung,
danach Patches oder Snapshot), `connection`, `audio-cue`, `toast`. Web → Server sendet Kommandos
(`startMatch`, `correctDart`, `addDart`, `removeDart`, `nextPlayer`, `undo`, `editTurn`, …), jeweils mit
zod validiert. REST für Spieler, Einstellungen, Statistiken, Backups, Export/Import und TTS-Audio
(`GET /api/tts/:hash.wav`).

---

## 8. Umsetzungsplan in Phasen

Jede Phase ist eine eigene Claude-Code-Session. Ablauf: Plan-Modus → Plan bestätigen → umsetzen →
Tests → `docs/PROGRESS.md` → Commit. Abnahmekriterien müssen erfüllt sein, bevor die nächste Phase beginnt.

### Phase 0 – Integration erkunden (mit Jonas am Board, ca. 1 Abend)
**Ziel:** Annahmen über darts-caller und Autodarts durch echte Daten ersetzen.
- Mini-Skript `tools/record-caller.ts`: verbindet sich mit darts-caller (ws und wss) und schreibt jede
  Nachricht mit Zeitstempel nach `fixtures/caller-<datum>.jsonl`.
- `broadcast-examples.dat` aus dem Peschi90-Repo auswerten.
- Jonas spielt ein Count-Up-Dummy-Spiel und protokolliert dabei folgende Szenarien:
  3 normale Darts → Takeout · Miss · Bounce-out · nur 1 Dart werfen und ziehen · Darts nicht ganz ziehen ·
  Bull/25 · Dummy-Spiel endet (Rundenlimit).
- Prüfen: Sendet darts-caller im Count-Up-Modus überhaupt Wurf-Events? (Falls nein: Dummy-Spiel X01 mit
  höchstem Startwert testen.) Gibt es Koordinaten? Wie heißt das Takeout-Event?
- Board Manager `http://localhost:3180` im Browser öffnen, DevTools → Netzwerk: welche lokalen
  Endpunkte nutzen „Reset“, „Start/Stop“ und die Statusanzeige? (WebSocket/REST notieren.)
- Klären, wie sich darts-caller anmeldet (Device-Flow oder `-U/-P`).
**Ergebnis:** `docs/integration-notes.md` mit Event-Tabelle (Typ, Felder, Beispiel), Fixtures für Tests,
bestätigter Startbefehl, Liste der Board-Manager-Endpunkte.
**Abnahme:** Jonas bestätigt die Notizen; mindestens 1 Fixture je Szenario liegt vor.

### Phase 1 – Repo-Gerüst und Engine X01
- pnpm-Workspace, TypeScript strict, ESLint/Prettier, Vitest, Sammelskript `pnpm verify` (typecheck, lint, Tests mit Coverage, build).
- `packages/engine`: Segment-Modell, Event-Typen, `reduce`, X01-Regeln (In/Out-Varianten, Bust,
  Legs/Sets, Platzierungen, Weiterspielen, Rundenlimit), Undo/Korrektur über Events.
- Checkout-Rechner mit vorberechneter Tabelle und konfigurierbaren Präferenzen.
- Zahl-zu-Wort Deutsch (`zahlZuWort(141) === 'hunderteinundvierzig'`).
**Abnahme:** ≥ 95 % Branch-Coverage in der Engine; Testfälle für alle Bust-Varianten, Double/Master
In/Out, Korrektur eines Darts mitten im Leg, Undo über Spielerwechsel hinweg, 12 Spieler mit
Weiterspielen bis zum letzten Platz; Checkout-Referenztabelle 2–170 stimmt.

### Phase 2 – Server-Kern
- Fastify-Server auf :4410, Datenverzeichnis nach §6, Migrationen, Backups, Einstellungen mit zod.
- `DartsCallerSource` (gegen die Fixtures aus Phase 0 getestet), `SimulatorSource`, `ManualSource`.
- `ConnectionMonitor` (darts-caller + Board-Manager-Ping), Reconnect mit Backoff.
- `GameService`: Kommandos → Events → Engine → Snapshot an alle Clients; Persistenz pro Event;
  Fortsetzen offener Matches nach Neustart.
- Projektion `darts` + Rebuild-Befehl.
**Abnahme:** Integrationstest spielt eine aufgezeichnete Fixture komplett durch und erreicht das erwartete
Ergebnis; Server-Neustart mitten im Leg → gleicher Stand; Migrationstest aus §6 grün.

### Phase 3 – Web-Grundgerüst und Spielbildschirm
- Design-Tokens, Schriften lokal, Grundlayout, Routing.
- Verbindungsstatus mit Detail-Panel; Start-Button-Sperre.
- Spielerverwaltung, Spielauswahl, Setup-Dialog inkl. Vorlagen.
- Spielbildschirm: Spielerliste (skaliert bis 20+), aktiver Spieler, Dart-Slots, Checkout-Leiste,
  SVG-Scheibe mit Markierung und Markern, Leg-/Match-Ende-Dialoge.
**Abnahme:** Playwright-E2E mit Simulator: 501 Double Out, 3 Spieler, ein Leg bis zum Ende; 15 Spieler
werden ohne Überlauf dargestellt; Start ist bei getrennter Verbindung gesperrt.

### Phase 4 – Korrekturen und Robustheit
- Dart ändern/hinzufügen/entfernen über Scheibe und Raster, Aufnahme beenden, mehrstufiges Undo,
  Verlauf mit Editieren, Puffer für „zu viele Darts“, Auto-Wechsel-Option, Tastenkürzel.
- Board-Reset-Button (setzt nur den Willy-Pally-Zustand zurück, siehe §3.7).
- Banner und Pausieren bei Verbindungsverlust.
**Abnahme:** E2E-Tests für jede Korrekturart; nachträgliche Änderung in Aufnahme 3 rechnet alle
Folgeaufnahmen korrekt neu (inkl. Bust, der dadurch entsteht oder wegfällt).

### Phase 5 – Ton und Sprecher
- Audio-Manager im Web (Kategorien, Ducking, Warteschlange, kein Überlappen von Ansagen).
- Sound-Pack-System + synthetisiertes Standard-Pack.
- Piper-Einbindung im Server (Prozess, Modell-Pfad aus Einstellungen), Vorgenerierung, Cache,
  Fallback Web Speech API.
- Ansage-Vorlagen und Ansagename pro Spieler.
**Abnahme:** Nach einer 180 hört man Effekt + „Hundertachtzig!“; Rest wird nach jeder Aufnahme in
< 300 ms angesagt (aus Cache); ohne Piper funktioniert der Fallback.

### Phase 6 – Statistiken und Historie
- Statistik-Queries auf `darts`, Spielerseite mit Kennzahlen, Zeitraumfilter, Verlaufsdiagramm,
  Heatmap, Doppelquoten, Match-Historie mit Wiedergabe.
- Export/Import, Backup-Verwaltung in den Einstellungen.
**Abnahme:** Kennzahlen stimmen mit einer von Hand nachgerechneten Test-Fixture überein; Export →
leere DB → Import ergibt identische Statistiken.

### Phase 7 – Feinschliff und Start
- TV-/Kiosk-Modus, Hochformat, `prefers-reduced-motion`, Fehlerzustände, leere Zustände.
- `start-willy-pally.bat`: startet den Server (und optional darts-caller mit gespeicherten Parametern)
  und öffnet den Browser.
- `README.md` (Deutsch): Einrichtung Schritt für Schritt, Dummy-Spiel anlegen, Problemlösung.
**Abnahme:** Jonas spielt einen Abend mit 7+ Spielern ohne Neustart; offene Punkte landen in
`docs/PROGRESS.md`.

### Phase 8 – optional
Cricket und Partyspiele über ein `GameMode`-Interface in der Engine, Teams, Handy-Fernbedienung,
direkter Board-Manager-Adapter.

---

## 9. Risiken

| Risiko | Auswirkung | Gegenmaßnahme |
|---|---|---|
| darts-caller sendet im Count-Up-Dummy keine oder andere Events | Kernfunktion fehlt | Phase 0 zuerst; Alternativen X01-Dummy oder Board-Manager-Adapter |
| Takeout wird bei < 3 Darts nicht gemeldet | Spieler bleibt hängen | Engine-eigener Zähler, Button, optionaler Auto-Wechsel |
| Dummy-Spiel endet nach Rundenlimit | Erkennung stoppt | Event erkennen, Hinweis in der UI |
| darts-caller-Update ändert das Format | Adapter bricht | Fixtures als Regressionstests, unbekannte Events nur loggen |
| Hintergrund-Tab mit play.autodarts.io wird vom Browser gedrosselt | Verzögerte Events | In Phase 0 testen, ggf. eigenes Browserfenster statt Tab |
| Autodarts-Nutzungsbedingungen | unklar | Nur lokale Weiterverarbeitung eigener Wurfdaten; bei Bedarf prüfen |

---

## 10. Offene Fragen an Jonas
1. Läuft alles auf einem Windows-PC (Autodarts-Client, darts-caller, Willy Pally)?
2. Worauf wird gespielt: Monitor/TV neben dem Board, Tablet oder beides?
3. Sollen Legs/Sets schon in v1 rein, oder reicht zunächst „ein Leg, Platzierungen ausspielen“?
4. Handy als Fernbedienung für Korrekturen gewünscht?
