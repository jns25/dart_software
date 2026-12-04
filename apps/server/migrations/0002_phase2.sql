-- Phase 2, zweiter Teil: Einstellungen, Spielvorlagen, Dart-Projektion für Statistiken, Rohlog.
-- Nur neue Tabellen; bestehende bleiben unverändert.

-- Jeder Schlüssel einzeln; unbekannte Schlüssel bleiben erhalten (PLAN §6 Nr. 4).
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE game_templates (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  config_json TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) STRICT;

-- Projektion aus match_events (jederzeit neu aufbaubar: pnpm db:rebuild-projections).
CREATE TABLE darts (
  match_id         TEXT NOT NULL REFERENCES matches (id),
  dart_id          INTEGER NOT NULL,
  set_no           INTEGER NOT NULL,
  leg_no           INTEGER NOT NULL,
  player_id        TEXT NOT NULL REFERENCES players (id),
  turn_no          INTEGER NOT NULL,
  round_no         INTEGER NOT NULL,
  dart_no          INTEGER NOT NULL,
  sector           INTEGER NOT NULL,
  ring             TEXT NOT NULL,
  points           INTEGER NOT NULL,
  scored           INTEGER NOT NULL,
  counted          INTEGER NOT NULL,
  remaining_before INTEGER NOT NULL,
  remaining_after  INTEGER NOT NULL,
  bust             INTEGER NOT NULL,
  checkout         INTEGER NOT NULL,
  source           TEXT NOT NULL,
  was_corrected    INTEGER NOT NULL,
  created_at       TEXT,
  PRIMARY KEY (match_id, dart_id)
) STRICT;

CREATE INDEX darts_by_player ON darts (player_id, match_id);

-- Rohe Nachrichten der Wurfquelle für die Fehlersuche, 14 Tage lang.
CREATE TABLE source_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at TEXT NOT NULL,
  source      TEXT NOT NULL,
  message     TEXT NOT NULL
) STRICT;

CREATE INDEX source_log_by_time ON source_log (received_at);
