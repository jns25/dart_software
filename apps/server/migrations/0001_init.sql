-- Erster Stand der Datenbank (PLAN.md §5). Diese Datei nie ändern: Änderungen kommen als neue,
-- höher nummerierte Migration.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  checksum   TEXT NOT NULL,
  applied_at TEXT NOT NULL
) STRICT;

CREATE TABLE players (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  call_name    TEXT NOT NULL,
  color        TEXT NOT NULL,
  walkon_sound TEXT,
  created_at   TEXT NOT NULL,
  archived_at  TEXT
) STRICT;

CREATE TABLE matches (
  id          TEXT PRIMARY KEY,
  mode        TEXT NOT NULL DEFAULT 'x01',
  config_json TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('running', 'finished', 'aborted')),
  started_at  TEXT NOT NULL,
  ended_at    TEXT,
  app_version TEXT NOT NULL
) STRICT;

CREATE TABLE match_players (
  match_id   TEXT NOT NULL REFERENCES matches (id),
  player_id  TEXT NOT NULL REFERENCES players (id),
  seat       INTEGER NOT NULL,
  team_id    TEXT,
  final_rank INTEGER,
  PRIMARY KEY (match_id, player_id)
) STRICT;

-- Append-only: Korrekturen und Rückgängig sind neue Ereignisse, nie Änderungen alter Zeilen.
CREATE TABLE match_events (
  match_id     TEXT NOT NULL REFERENCES matches (id),
  seq          INTEGER NOT NULL,
  type         TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (match_id, seq)
) STRICT;

CREATE TRIGGER match_events_no_update BEFORE UPDATE ON match_events
BEGIN
  SELECT RAISE(ABORT, 'match_events ist append-only');
END;

CREATE TRIGGER match_events_no_delete BEFORE DELETE ON match_events
BEGIN
  SELECT RAISE(ABORT, 'match_events ist append-only');
END;

-- Spieler werden archiviert, nie gelöscht (ihre Statistik hängt daran).
CREATE TRIGGER players_no_delete BEFORE DELETE ON players
BEGIN
  SELECT RAISE(ABORT, 'Spieler werden nie gelöscht, nur archiviert');
END;

CREATE INDEX match_events_by_match ON match_events (match_id, seq);
CREATE INDEX matches_by_status ON matches (status, started_at);
