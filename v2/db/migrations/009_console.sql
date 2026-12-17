ALTER TABLE settings ADD COLUMN show_rates INTEGER NOT NULL DEFAULT 1 CHECK(show_rates IN (0,1));
ALTER TABLE settings ADD COLUMN show_coin INTEGER NOT NULL DEFAULT 1 CHECK(show_coin IN (0,1));
ALTER TABLE settings ADD COLUMN show_voucher INTEGER NOT NULL DEFAULT 1 CHECK(show_voucher IN (0,1));
CREATE INDEX audit_time ON audit(at,id);
CREATE INDEX closed_leases ON leases(closed);
CREATE INDEX voucher_dates ON vouchers(issued);
PRAGMA user_version=9;
