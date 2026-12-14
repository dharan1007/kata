CREATE TABLE IF NOT EXISTS citation_audit_passes (
  payment_id TEXT PRIMARY KEY,
  checkout_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  paid_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  audit_owner TEXT,
  audit_until INTEGER,
  input_hash TEXT,
  result_json TEXT
);
