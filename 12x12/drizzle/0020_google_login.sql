ALTER TABLE login_accounts ADD COLUMN google_oidc_subject TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX login_accounts_google_oidc_subject ON login_accounts(google_oidc_subject) WHERE google_oidc_subject IS NOT NULL;
--> statement-breakpoint
CREATE TABLE google_signin_attempts (
  digest TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,
  expires INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('login', 'register', 'profile')),
  return_to TEXT NOT NULL,
  account_id TEXT,
  referral TEXT,
  legacy_referral TEXT
);
