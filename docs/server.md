# Server (`apps/server`)

Fastify-Server auf Port 4410. Stand: schlanke Variante von Phase 2. Es gibt **Simulator** statt Wurferkennung und
eine **SQLite-Datenbank** im Datenordner (siehe Abschnitt „Speicherung“). Spiele und Spieler überleben einen Neustart,
ein laufendes Spiel wird danach fortgesetzt. Im Simulator-Modus werden vier Demo-Spieler angelegt, wenn die Liste leer ist.

## Starten

```powershell
pnpm install
pnpm dev        # Server mit Neustart bei Codeänderungen (tsx watch)
pnpm start      # Server ohne Watch
```

| Variable | Standard | Bedeutung |
|---|---|---|
| `WP_HOST` | `127.0.0.1` | Auf `0.0.0.0` setzen, um vom Handy/Tablet im LAN zuzugreifen |
| `WP_PORT` | `4410` | Port |
| `WP_SOURCE` | `simulator` | Wurfquelle: `simulator` oder `autodarts` (Autodarts-Cloud, siehe unten) |
| `WP_SEED_PLAYERS` | `1` | Demo-Spieler anlegen, wenn die Liste leer ist (nur Simulator) |
| `WP_DATA_DIR` | `%APPDATA%\WillyPally` bzw. `~/.local/share/willy-pally` | Datenordner außerhalb des Programmordners (PLAN §6); enthält `willy.db`, `willy-simulator.db`, `backups/` und `sounds/` |
| `WP_WEB_DIR` | `apps/web/dist` | Ordner mit der gebauten Oberfläche; liegt er vor, liefert der Server sie unter `/` aus |

Kontrolle: `http://127.0.0.1:4410/api/health` liefert `{"ok":true}`, `http://127.0.0.1:4410/api/state` den kompletten Stand.

## Aufbau

```
SimulatorSource ──dart/board-cleared──► GameService ──► Engine (reduce) ──► Snapshot ──► WebSocket /ws
                                            ▲                                   │
              Befehle vom Browser ──────────┘                               alle Clients
SqliteEventStore   SqlitePlayerRepository   ConnectionMonitor (Ampel)
```

- `sources/types.ts` – Schnittstelle `ThrowSource` (PLAN §7). `sources/simulator.ts` ist die erste Umsetzung.
- `game-service.ts` – wandelt Befehle und Wurfquellen-Ereignisse in Events um, hält den aktuellen Spielstand,
  prüft Befehle (`CommandError` mit Code und deutscher Meldung).
- `connection.ts` – Ampel grün/gelb/rot aus dem Zustand aller Quellen. „Spiel starten“ geht nur bei grün.
- `event-store.ts`, `players.ts` – Schnittstellen (`EventStore`, `PlayerRepository`) mit Speicher-Varianten für Tests; `db/` enthält die SQLite-Umsetzungen.

## WebSocket `/ws`

Beim Verbinden und nach jeder Änderung schickt der Server den kompletten Stand:

```json
{ "type": "state", "snapshot": { "version": 12, "players": [...], "connection": {...},
  "simulator": true, "match": { "id": "...", "state": {...}, "checkout": {...}, "undoTarget": 7 } } }
```

`snapshot.match.state` ist der `MatchState` der Engine, `checkout` die Daten der Checkout-Leiste.

Befehle vom Browser (JSON, optional mit `id`; der Server antwortet mit `{"type":"ack","id":...}` oder
`{"type":"error","id":...,"code":...,"message":...}`):

| Befehl | Felder | Wirkung |
|---|---|---|
| `createMatch` | `playerIds[]` (Reihenfolge = Wurfreihenfolge), `config` (alle Felder optional) | Neues Spiel; ein laufendes wird als abgebrochen gespeichert |
| `abortMatch` | – | Spiel abbrechen |
| `undo` | – | Letztes wirksames Ereignis zurücknehmen |
| `nextPlayer` | – | Aufnahme beenden / Spieler überspringen |
| `addDart` | `segment`, `afterSeq` (oder `null` = ans Ende) | Dart hinzufügen (Bounce-out, nicht erkannt) |
| `correctDart` | `dartId`, `segment` | Dart ändern |
| `removeDart` | `dartId` | Dart entfernen |
| `simThrow` | `segment` | Simulator: Dart in dieses Segment |
| `simThrowAt` | `x`, `y` (mm vom Bull, y nach oben) | Simulator: Dart an Position |
| `simRandom` | `sigma` (mm, Standard 22) | Simulator: zielt aufs Finish bzw. T20, mit Streuung |
| `simTakeout` | – | Simulator: Board geleert |
| `simConnection` | `connected` | Simulator: Verbindungsabbruch vortäuschen bzw. beenden (Ampel springt auf Rot, Start gesperrt) |

`segment` ist `{ "sector": 20, "ring": "T" }`; Ringe `S D T SB DB MISS`, Sektor 25 für Bull, 0 für Miss.

Fehlercodes: `not-ready`, `no-match`, `match-over`, `nothing-to-undo`, `unknown-target`, `unknown-player`,
`duplicate-player`, `archived-player`, `no-simulator`, `bad-command`, `bad-json`, `internal`.

## REST

`GET /api/health`, `GET /api/state`, `GET /api/players`, `POST /api/players` (`name`, `callName?`, `color?`),
`PATCH /api/players/:id`, `POST /api/players/:id/archive`, `POST /api/players/:id/unarchive`.
Spieler werden nie gelöscht, nur archiviert.
`GET /api/sounds` listet die Sound-Packs (Ordner mit `manifest.json` im Datenordner `sounds/`), `GET /sounds/<Pack>/<Datei>` liefert deren Dateien.

## Noch nicht enthalten (Rest von Phase 2)

- SQLite, Migrationen, Backups, Datenverzeichnis nach PLAN §6; Fortsetzen nach Neustart.
- Einstellungen mit zod, Projektion `darts` für die Statistik.
- `DartsCallerSource` (wartet auf Phase 0), Board-Manager-Ping und „keine Nachricht seit X Minuten“ in der Ampel.

## Speicherung (SQLite)

Die Datenbank liegt **außerhalb des Repos** im Datenordner (`WP_DATA_DIR`). Mit `WP_SOURCE=simulator` heißt sie
`willy-simulator.db`, sonst `willy.db`, damit Testwürfe nie mit echten Spielen vermischt werden.

- **Migrationen:** `apps/server/migrations/NNNN_*.sql`, lückenlos nummeriert, jede in einer Transaktion; der Stand steht in
  `meta.schema_version`. Bestehende Migrationen werden nie geändert. `migrations/checksums.json` hält die SHA-256-Summe jeder
  Migration (Zeilenenden egal); stimmt eine nicht, startet der Server nicht. Nach dem Anlegen einer neuen Migration:
  `pnpm --filter @willy-pally/server db:checksums`. Schlägt eine Migration fehl, wird sie zurückgerollt.
- **Sicherungen** (`<Datenordner>/backups/`, je Art die letzten 30): vor jeder Migration `willy-vor-migration-v<N>-<Zeit>.db`,
  beim ersten Start des Tages `willy-taeglich-<Datum>.db`. Erstellt per `VACUUM INTO`, also vollständige, lesbare Datenbanken.
- **Neuere Datenbank:** Stammt die Datei aus einer neueren Programmversion, öffnet der Server sie nur lesend. Befehle und
  Spieler-Änderungen werden mit einer Meldung abgelehnt (`read-only`, HTTP 409); die Oberfläche zeigt oben einen Hinweis.
- **Schutz:** `match_events` ist append-only (Trigger gegen UPDATE/DELETE), Spieler lassen sich nicht löschen, nur archivieren.
- **Fortsetzen:** Beim Start lädt der Server das zuletzt laufende Spiel und baut den Stand per `reduce(events)` neu auf.
  Beendete und abgebrochene Spiele bleiben mit Status und Platzierungen gespeichert. Ein unlesbares Spiel wird geloggt und
  übersprungen, es verhindert den Start nicht.
- `better-sqlite3` lädt bei `pnpm install` ein vorgebautes Binary (Build-Skripte sind in `pnpm-workspace.yaml` erlaubt).

### Weitere Tabellen (Migration 0002)

- **`settings`:** jeder Schlüssel einzeln. Bekannte Schlüssel (Farbe, Theme, Lautstärke, letzte Spielart …) werden beim
  Schreiben mit zod geprüft, unbekannte bleiben unverändert erhalten. Ein Schreibzugriff mit einem ungültigen Wert ändert gar nichts.
  Der Browser gleicht sich beim Start mit dem Server ab (Server gewinnt; was nur der Browser kennt, wird einmal hochgeladen).
- **`game_templates`:** gespeicherte Spielarten, gleicher Name ersetzt die Vorlage.
- **`darts`:** Projektion für Statistiken, wird nach jedem Ereignis für das betroffene Spiel neu geschrieben (Korrektur und Undo
  inklusive). Neu aufbauen aus dem Ereignislog: Server beenden, dann `pnpm --filter @willy-pally/server db:rebuild-projections`.
- **`source_log`:** rohe Nachrichten der Wurfquelle (`SourceLog.record`), Aufräumen nach 14 Tagen beim Start. Der Simulator schreibt
  nichts hinein; die `DartsCallerSource` wird es nutzen.

### REST für Daten

| Aufruf | Wirkung |
|---|---|
| `GET /api/settings`, `PUT /api/settings` (Objekt mit Schlüsseln), `DELETE /api/settings` | Einstellungen lesen, setzen, auf Standard zurück |
| `GET /api/templates`, `POST /api/templates` (`name`, `config`), `DELETE /api/templates/:id` | Spielvorlagen |
| `GET /api/export` | Alles als JSON (`format: willy-pally-export`, `version: 1`): Spieler, Einstellungen, Vorlagen, Spiele mit Ereignissen |
| `POST /api/import` | Fügt hinzu, was fehlt; vorhandene Einträge bleiben unverändert; ein laufendes Spiel kommt als abgebrochen. Vorher Sicherung `…-vor-import-…`. Eine ungültige Datei ändert nichts |
| `GET /api/backups`, `POST /api/backups`, `GET /api/backups/:name` | Sicherungen auflisten, von Hand anlegen, herunterladen |

Zurückspielen einer Sicherung: Server beenden, die Datei statt `willy.db` in den Datenordner legen (die alten `-wal`/`-shm`-Dateien entfernen).
In einer schreibgeschützten Datenbank sind Änderungen an Spielern, Einstellungen, Vorlagen und Import gesperrt (HTTP 409).

## Spielerstatistik

`GET /api/players/:id/stats?range=all|30d|7d|today&simulator=0|1` rechnet alles aus der Tabelle
`darts` (nur gezählte Darts, `src/db/player-stats.ts`), nichts wird gespeichert. Neue Kennzahlen
gelten damit rückwirkend. Simulator-Würfe zählen nur mit `simulator=1`.

- Average: Punkte der Aufnahmen / Darts × 3. Eine Bust-Aufnahme zählt 0. First 9: die ersten drei
  Aufnahmen jedes Legs.
- Doppelquote: Darts bei einem Rest von 2 bis 40 (gerade) oder 50, davon Treffer zum Gewinn.
- Höchstes Finish: Rest zu Beginn der Aufnahme, mit der das Leg gewonnen wurde.
- Siege: `match_players.final_rank = 1` in beendeten Spielen.
- Verlauf: Average je Spiel, die letzten 30 Spiele. Trefferverteilung: Treffer je Feld (`20:T`, `25:DB`).

## Wurfquelle Autodarts (ohne darts-caller)

`WP_SOURCE=autodarts` verbindet sich selbst mit der Autodarts-Cloud (`src/sources/autodarts-cloud.ts`), darts-caller wird nicht gebraucht.
Das Vorgehen folgt dem MIT-lizenzierten ioBroker-Adapter `inventwo/ioBroker.autodarts` (`lib/cloud.js`): Login mit E-Mail und Passwort
(`api.autodarts.com/auth/v1/login`), Token-Erneuerung bei 80 % der Laufzeit, Ticket holen, WebSocket `play.ws.autodarts.com/ms/v0/subscribe`,
dann die Themen `<Board-ID>.events`, `.state` und `.matches` abonnieren. Bei Verbindungsverlust gibt es neue Versuche nach 3, 6, 12 … bis 60 s.
Ein Konto mit Zwei-Faktor-Anmeldung funktioniert so nicht.

**Einrichten in der Oberfläche:** Einstellungen → Wurfquelle. Dort wählst du zwischen Autodarts und Simulator (Wechsel ohne Neustart,
die Wahl wird in `wurfquelle.json` im Datenordner gemerkt), trägst E-Mail, Passwort und Board-ID ein, prüfst mit „Verbindung testen“
(Login, Ticket, Board-Kanal; es wird nichts gespeichert und eine laufende Verbindung bleibt unberührt) und speichert.
Ein leeres Passwortfeld behält das gespeicherte Passwort. Das Passwort wird nie zurück an den Browser geschickt.

**Zugangsdaten:** Datei `autodarts.json` im Datenordner (wird von der Oberfläche geschrieben, von Hand geht auch) oder die Variablen
`WP_AUTODARTS_EMAIL`, `WP_AUTODARTS_PASSWORD`, `WP_AUTODARTS_BOARD_ID` (gewinnen und sperren die Felder in der Oberfläche):

```json
{ "email": "name@example.de", "password": "…", "boardId": "…" }
```

Die Board-ID steht auf play.autodarts.io unter „Meine Boards“. Die Dateien liegen bewusst nicht in der Datenbank, Export und Sicherungen enthalten das Passwort also nicht.
`WP_SOURCE` legt nur die Startquelle fest, solange noch nichts in den Einstellungen gewählt wurde; die Datenbank (`willy-simulator.db` bei `WP_SOURCE=simulator`) bleibt davon unberührt.

**Live-Mitschnitt:** Ist Autodarts gewählt, zeigt der Bereich die letzten 30 Rohnachrichten und zählt Würfe, Takeouts und nicht erkannte Nachrichten
(`GET /api/source/log`). Beendet Autodarts sein Spiel, meldet die Verbindungsanzeige das, bis wieder ein Wurf kommt.

**API:** `GET/PUT /api/source`, `PUT/DELETE /api/source/autodarts`, `POST /api/source/autodarts/test`.

**Regeln im Code:** Nur die Segmente der Würfe zählen, jeder Dart wird einmal weitergegeben (Autodarts-Nummern werden ignoriert). „Board geleert“
kommt einmal pro Takeout und nur, wenn vorher Darts gefallen sind. Unbekannte Nachrichten werden ignoriert.

**Noch nicht geprüft:** Das Nachrichtenformat stammt aus dem Adapter, nicht von einem echten Board. Alle Rohnachrichten landen 14 Tage lang in
`source_log`; am Board einmal ein Dummy-Spiel mitschneiden und `autodarts-messages.ts` gegen die echten Daten prüfen (Koordinaten werden noch nicht übernommen).

## Portables Paket für Windows

`pnpm package` baut `release/WillyPally-<Version>-win-x64.zip` (`scripts/package.mjs`): Oberfläche bauen, Server mit esbuild zu einer Datei bündeln,
dazu `node.exe`, die Web-Dateien, die Migrationen und die native SQLite-Datei (`better-sqlite3`, win32-x64). Das Ergebnis läuft ohne Installation.
`Willy Pally starten.bat` setzt `WP_WEB_DIR`, `WP_MIGRATIONS_DIR` und `WP_VERSION`, startet den Server und öffnet den Browser.
Die Daten liegen wie sonst in `%APPDATA%\WillyPally` und überstehen ein Ersetzen des Programmordners.

Ohne `WP_SOURCE` startet der Server mit Autodarts und nutzt `willy.db`. Nur `WP_SOURCE=simulator` (Entwicklung, E2E) nimmt `willy-simulator.db`.
Das Paket ist nur auf Windows baubar und noch nicht signiert; SmartScreen kann bei der `.bat` nachfragen.
