-- Keep the transition and deposit evidence guards from 0013. They allow an
-- audited cashier decision against the saved hash and reject duplicate credits.
DROP TRIGGER IF EXISTS manual_verified_deposit_only;
