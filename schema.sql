CREATE TABLE IF NOT EXISTS citation_audit_passes (
  payment_id TEXT PRIMARY KEY NOT NULL,
  checkout_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  paid_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimed_at TEXT,
  audit_owner TEXT,
  audit_until INTEGER,
  input_hash TEXT,
  result_json TEXT
);
