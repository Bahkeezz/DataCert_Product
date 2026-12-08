-- DataCert: Connect Zoho
-- One row per person who connected Zoho. The refresh token is encrypted (AES-256-GCM)
-- by the app before it is saved. The app also creates this table itself if it's missing.

CREATE TABLE IF NOT EXISTS zoho_connections (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_enc text NOT NULL,
  accounts_server text NOT NULL,
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
