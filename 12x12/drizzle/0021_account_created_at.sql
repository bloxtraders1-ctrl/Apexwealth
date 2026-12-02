ALTER TABLE login_accounts ADD COLUMN created_at INTEGER;
--> statement-breakpoint
CREATE TRIGGER login_accounts_record_signup AFTER INSERT ON login_accounts
WHEN NEW.created_at IS NULL
BEGIN
 UPDATE login_accounts SET created_at=unixepoch() WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE INDEX login_accounts_referred_by ON login_accounts(referred_by,created_at,id);
