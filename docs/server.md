# Server (`apps/server`)

Fastify-Server auf Port 4410. Stand: schlanke Variante von Phase 2. Es gibt **Simulator** statt Wurferkennung und
einen **Speicher im Arbeitsspeicher** statt SQLite. Beim Neustart sind Spiele und Spieler weg
(im Simulator-Modus werden vier Demo-Spieler angelegt).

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
| `WP_SOURCE` | `simulator` | Wurfquelle. `darts-caller` ist noch nicht gebaut und bricht den Start ab |
| `WP_SEED_PLAYERS` | `1` | Demo-Spieler anlegen, wenn die Liste leer ist (nur Simulator) |
| `WP_DATA_DIR` | `%APPDATA%\WillyPally` bzw. `~/.local/share/willy-pally` | Datenordner außerhalb des Programmordners (PLAN §6); bisher nur `sounds/` genutzt |
| `WP_WEB_DIR` | `apps/web/dist` | Ordner mit der gebauten Oberfläche; liegt er vor, liefert der Server sie unter `/` aus |

Kontrolle: `http://127.0.0.1:4410/api/health` liefert `{"ok":true}`, `http://127.0.0.1:4410/api/state` den kompletten Stand.

## Aufbau

```
SimulatorSource ──dart/board-cleared──► GameService ──► Engine (reduce) ──► Snapshot ──► WebSocket /ws
                                            ▲                                   │
              Befehle vom Browser ──────────┘                               alle Clients
EventStore (Speicher)   PlayerRegistry (Speicher)   ConnectionMonitor (Ampel)
```

- `sources/types.ts` – Schnittstelle `ThrowSource` (PLAN §7). `sources/simulator.ts` ist die erste Umsetzung.
- `game-service.ts` – wandelt Befehle und Wurfquellen-Ereignisse in Events um, hält den aktuellen Spielstand,
  prüft Befehle (`CommandError` mit Code und deutscher Meldung).
- `connection.ts` – Ampel grün/gelb/rot aus dem Zustand aller Quellen. „Spiel starten“ geht nur bei grün.
- `event-store.ts`, `players.ts` – Platzhalter, die später durch SQLite ersetzt werden.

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
