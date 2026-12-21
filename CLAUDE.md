# CLAUDE.md – Willy Pally

Lokale Dart-Spieloberfläche. Autodarts erkennt die Pfeile (im Hintergrund läuft ein 1-Spieler-Dummy-Spiel),
darts-caller (Peschi90) leitet die Würfe per WebSocket weiter, **Willy Pally macht die komplette Spiellogik und UI**.
Vollständige Spezifikation und Phasenplan: `docs/PLAN.md`. Aktueller Stand: `docs/PROGRESS.md`.

## Sprache
- UI-Texte, Sprachausgabe, Commit-Messages und Doku: **Deutsch**.
- Code (Bezeichner, Kommentare): Englisch.

## Stack (nicht ohne Rückfrage ändern)
- Node.js 22 LTS, TypeScript strict, pnpm Workspaces
- `packages/engine` – reine Spiellogik (keine I/O, keine Abhängigkeiten außer zod), 100 % unit-getestet (Vitest)
- `apps/server` – Fastify + ws + better-sqlite3, Adapter für Wurfquellen, Event-Log, TTS
- `apps/web` – React + Vite + Zustand, SVG-Dartscheibe, CSS Modules mit Design-Tokens (kein UI-Kit)
- Tests: Vitest (Engine/Server), Playwright (E2E mit Simulator-Adapter)

## Harte Regeln
1. **Daten sind heilig.** Niemals Tabellen/Spalten löschen oder umbenennen, niemals die DB zurücksetzen,
   niemals bestehende Migrationen ändern. Nur neue, vorwärtsgerichtete Migrationen (`apps/server/migrations/NNNN_*.sql`).
   Vor jeder Migration läuft automatisch ein Backup. Die DB liegt **außerhalb** des Repos (siehe `docs/PLAN.md` §6).
2. **Engine ist die Wahrheit.** Autodarts liefert nur rohe Würfe und „Board geleert“. Spielerwechsel, Bust,
   Checkout, Dart-Zählung entscheidet ausschließlich die Engine. Die Dart-Nummer von Autodarts wird ignoriert.
3. **Event-Sourcing.** Jede Spieländerung ist ein Event im Event-Log. Zustand = `reduce(events)`.
   Undo/Korrektur = neues Event, nie Mutation alter Events.
4. **Offline.** Die App selbst lädt nichts aus dem Internet: Fonts, Sounds, TTS-Modelle liegen lokal.
   Einzige Ausnahmen: die Autodarts-Wurfquelle und der Update-Check bei GitHub (nur die neueste Version
   des Repos `jns25/dart_software`; abschaltbar unter Einstellungen → Updates). Ein Update wird nur nach
   Klick geladen, gegen die mitveröffentlichte SHA-256-Prüfsumme geprüft und nie während eines Spiels eingespielt.
5. **Kein Spielerlimit.** Nirgends eine feste Obergrenze einbauen; UI muss 2 bis 20+ Spieler sauber darstellen.
6. Kein Feature ohne Tests in der Engine. Kein UI-Flow ohne Test mit dem Simulator-Adapter.
7. Unbekannte darts-caller-Nachrichten werden geloggt und ignoriert, nie ein Absturz.

## Arbeitsweise
- Eine Phase aus `docs/PLAN.md` pro Session. Erst planen, dann umsetzen.
- Am Ende jeder Phase: `pnpm verify` grün, `docs/PROGRESS.md` aktualisieren, Commit.
- Unsicherheiten über das Autodarts-/darts-caller-Format: in `docs/integration-notes.md` nachsehen
  (Ergebnis von Phase 0), nicht raten. Fehlt die Info: Jonas fragen.

## Befehle
- `pnpm dev` – Server + Web im Dev-Modus (Simulator-Adapter, wenn `WP_SOURCE=simulator`)
- `pnpm test` / `pnpm test:e2e` / `pnpm lint` / `pnpm typecheck` / `pnpm build`
- `pnpm verify` – alles zusammen (typecheck, lint, Tests mit Coverage, build); vor jedem Commit grün
- `pnpm release` – veröffentlicht das Paket als GitHub-Release (Version aus `apps/server/package.json` vorher erhöhen; `--dry-run` zum Probieren). Laufende Programme finden es beim Start.
- `pnpm package` – baut das portable Windows-Paket `release/WillyPally-<Version>-win-x64.zip` (eigenes node.exe, kein Install nötig)
- `pnpm start` – Produktionsstart, Server liefert gebautes Web unter http://localhost:4410
