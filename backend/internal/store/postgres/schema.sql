CREATE TABLE IF NOT EXISTS seasons (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'Europe/London',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    game_variant TEXT NOT NULL DEFAULT '501',
    legs_to_win INTEGER NOT NULL DEFAULT 3,
    games_per_week INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS divisions (
    id BIGSERIAL PRIMARY KEY,
    season_id BIGINT NOT NULL REFERENCES seasons (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 1,
    slack_public_channel_id TEXT NOT NULL DEFAULT '',
    UNIQUE (season_id, slug)
);

ALTER TABLE seasons ADD COLUMN IF NOT EXISTS game_variant TEXT NOT NULL DEFAULT '501';
ALTER TABLE seasons ADD COLUMN IF NOT EXISTS legs_to_win INTEGER NOT NULL DEFAULT 3;
ALTER TABLE seasons ADD COLUMN IF NOT EXISTS games_per_week INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS players (
    id BIGSERIAL PRIMARY KEY,
    season_id BIGINT NOT NULL REFERENCES seasons (id) ON DELETE CASCADE,
    division_id BIGINT REFERENCES divisions (id) ON DELETE SET NULL,
    display_name TEXT NOT NULL,
    display_name_normalized TEXT NOT NULL,
    nickname TEXT,
    status TEXT NOT NULL DEFAULT 'waitlist',
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (season_id, display_name_normalized)
);

ALTER TABLE players DROP CONSTRAINT IF EXISTS players_display_name_normalized_key;
CREATE UNIQUE INDEX IF NOT EXISTS players_season_id_display_name_normalized_key
    ON players (season_id, display_name_normalized);

ALTER TABLE players ADD COLUMN IF NOT EXISTS division_id BIGINT REFERENCES divisions (id) ON DELETE SET NULL;
ALTER TABLE players ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'waitlist';
ALTER TABLE players ADD COLUMN IF NOT EXISTS autodarts_username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS players_season_autodarts_username_key
    ON players (season_id, autodarts_username) WHERE autodarts_username IS NOT NULL;

CREATE TABLE IF NOT EXISTS fixtures (
    id BIGSERIAL PRIMARY KEY,
    season_id BIGINT NOT NULL REFERENCES seasons (id) ON DELETE CASCADE,
    division_id BIGINT NOT NULL REFERENCES divisions (id) ON DELETE CASCADE,
    week_number INTEGER NOT NULL,
    scheduled_at TIMESTAMPTZ NOT NULL,
    player_one_id BIGINT NOT NULL REFERENCES players (id),
    player_two_id BIGINT NOT NULL REFERENCES players (id),
    game_variant TEXT NOT NULL DEFAULT '501',
    legs_to_win INTEGER NOT NULL DEFAULT 3,
    status TEXT NOT NULL DEFAULT 'scheduled'
);

ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS division_id BIGINT REFERENCES divisions (id) ON DELETE CASCADE;

INSERT INTO divisions (season_id, name, slug)
SELECT DISTINCT season_id, 'Division 1', 'division-1'
FROM fixtures WHERE division_id IS NULL
ON CONFLICT (season_id, slug) DO NOTHING;

UPDATE players p SET division_id = d.id, status = 'assigned'
FROM divisions d
WHERE p.season_id = d.season_id AND d.slug = 'division-1' AND p.division_id IS NULL
  AND EXISTS (SELECT 1 FROM fixtures f WHERE f.season_id = p.season_id AND f.division_id IS NULL);

UPDATE fixtures f SET division_id = d.id
FROM divisions d
WHERE f.season_id = d.season_id AND d.slug = 'division-1' AND f.division_id IS NULL;

ALTER TABLE fixtures ALTER COLUMN division_id SET NOT NULL;

CREATE TABLE IF NOT EXISTS results (
    id BIGSERIAL PRIMARY KEY,
    fixture_id BIGINT NOT NULL UNIQUE REFERENCES fixtures (id) ON DELETE CASCADE,
    player_one_legs INTEGER NOT NULL,
    player_two_legs INTEGER NOT NULL,
    player_one_average DOUBLE PRECISION,
    player_two_average DOUBLE PRECISION,
    winner_id BIGINT NOT NULL REFERENCES players (id),
    entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE results ADD COLUMN IF NOT EXISTS player_one_average DOUBLE PRECISION;
ALTER TABLE results ADD COLUMN IF NOT EXISTS player_two_average DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS admin_audit_log (
    id BIGSERIAL PRIMARY KEY,
    fixture_id BIGINT NOT NULL REFERENCES fixtures (id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    old_payload JSONB,
    new_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pending_results (
    id BIGSERIAL PRIMARY KEY,
    external_match_id TEXT UNIQUE,
    player_one_name TEXT NOT NULL,
    player_one_legs INTEGER NOT NULL,
    player_one_average DOUBLE PRECISION,
    player_two_name TEXT NOT NULL,
    player_two_legs INTEGER NOT NULL,
    player_two_average DOUBLE PRECISION,
    status TEXT NOT NULL DEFAULT 'pending',
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    confirmed_at TIMESTAMPTZ,
    confirmed_by TEXT
);

CREATE INDEX IF NOT EXISTS pending_results_status_idx ON pending_results (status, received_at);

CREATE TABLE IF NOT EXISTS tournaments (
    slug TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    starts_on DATE NOT NULL,
    registration_open BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS tournament_entries (
    id BIGSERIAL PRIMARY KEY,
    tournament_slug TEXT NOT NULL REFERENCES tournaments (slug),
    display_name TEXT NOT NULL,
    display_name_normalized TEXT NOT NULL,
    nickname TEXT NOT NULL,
    registered_at TIMESTAMPTZ NOT NULL,
    UNIQUE (tournament_slug, display_name_normalized)
);

ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS bracket JSONB;
ALTER TABLE tournaments
    ADD COLUMN IF NOT EXISTS game_variant TEXT NOT NULL DEFAULT '501' CHECK (game_variant IN ('301', '501')),
    ADD COLUMN IF NOT EXISTS legs_to_win INTEGER NOT NULL DEFAULT 3 CHECK (legs_to_win >= 1),
    ADD COLUMN IF NOT EXISTS ends_on DATE CHECK (ends_on >= starts_on),
    ADD COLUMN IF NOT EXISTS pairing TEXT NOT NULL DEFAULT '' CHECK (pairing IN ('', 'random', 'manual')),
    ADD COLUMN IF NOT EXISTS pairs JSONB;
ALTER TABLE tournament_entries ADD COLUMN IF NOT EXISTS autodarts_username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS tournament_entries_autodarts_username_key
    ON tournament_entries (tournament_slug, autodarts_username) WHERE autodarts_username IS NOT NULL;
