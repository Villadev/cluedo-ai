CREATE TABLE games (
  id text PRIMARY KEY,
  payload jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('LOBBY', 'GENERATING', 'PLAYER_INFO', 'PLAYING', 'FINISHED')),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CHECK (jsonb_typeof(payload) = 'object'),
  CHECK ((payload->>'id' = id) IS TRUE),
  CHECK ((payload->>'state' = state) IS TRUE)
);

CREATE INDEX games_state_idx ON games (state);
CREATE INDEX games_updated_at_idx ON games (updated_at DESC);
