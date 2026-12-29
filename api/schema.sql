-- SQLite, on Cloudflare D1. Times are in seconds since 1970. Running this again changes nothing.
CREATE TABLE IF NOT EXISTS licenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_start TEXT NOT NULL,               -- the key's first 4 characters, to find it by. A few may share them
  key_hash TEXT NOT NULL,                -- scrypt of the whole key, with a salt of its own. The key itself is only shown when it's made
  seats INTEGER NOT NULL DEFAULT 1 CHECK (seats > 0), -- how many devices can have a token at once
  source TEXT NOT NULL DEFAULT '',       -- where it's sold: steam, itch, ...
  buyer_name TEXT NOT NULL DEFAULT '',
  buyer_email TEXT NOT NULL DEFAULT '',
  order_ref TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  revoked_at INTEGER                     -- refunded or leaked: its devices are refused from then on
);
CREATE INDEX IF NOT EXISTS licenses_start ON licenses (key_start);
CREATE INDEX IF NOT EXISTS licenses_email ON licenses (buyer_email);

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_id INTEGER NOT NULL REFERENCES licenses (id),
  device TEXT NOT NULL,                  -- the random id that the browser made for itself
  name TEXT NOT NULL DEFAULT '',         -- such as "Firefox on Linux"
  created_at INTEGER NOT NULL,
  last_used INTEGER NOT NULL,
  issued_at INTEGER NOT NULL,            -- of the newest token
  expires_at INTEGER NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 1,     -- how many it was given so far
  released_at INTEGER,                   -- its seat was given back
  UNIQUE (license_id, device)
);
