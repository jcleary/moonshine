-- Generic doc store (Firestore-style collections), per docs/DATA_MODEL.md.
CREATE TABLE docs (
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,            -- JSON
  updated_at INTEGER NOT NULL,         -- ms, from the client (LWW key)
  deleted    INTEGER NOT NULL DEFAULT 0,
  seq        INTEGER NOT NULL,         -- server change sequence
  PRIMARY KEY (collection, id)
);
CREATE INDEX docs_seq ON docs(seq);

CREATE TABLE meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
INSERT INTO meta (k, v) VALUES ('seq', 0);

CREATE TABLE devices (
  id         TEXT PRIMARY KEY,
  name       TEXT,
  token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen  INTEGER
);
CREATE UNIQUE INDEX devices_token_hash ON devices(token_hash);

-- One-time codes for pairing a new device (POST /auth/pair-code, /auth/device).
CREATE TABLE pairing_codes (
  code       TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
