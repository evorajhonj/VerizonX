ALTER TABLE stations ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1));
ALTER TABLE customers ADD COLUMN station INTEGER NOT NULL DEFAULT 1;
CREATE TRIGGER station_valid BEFORE UPDATE OF station ON customers
WHEN NOT EXISTS(SELECT 1 FROM stations WHERE id=NEW.station AND enabled)
BEGIN SELECT RAISE(ABORT,'unknown station'); END;
CREATE INDEX station_receipts ON receipts(station);
CREATE INDEX station_unspent ON batches(station,spent_on);
PRAGMA user_version=5;
