CREATE TABLE tariffs (
 pulses INTEGER PRIMARY KEY CHECK(pulses IN (1,5,10)),
 minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 10080),
 bonus INTEGER NOT NULL DEFAULT 0 CHECK(bonus BETWEEN 0 AND 10080),
 until_ms INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 0
) STRICT;
INSERT INTO tariffs(pulses,minutes) VALUES(1,15),(5,60),(10,180);

CREATE TABLE vouchers (
 id INTEGER PRIMARY KEY, digest TEXT UNIQUE NOT NULL,
 minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 10080),
 issued INTEGER NOT NULL, expires INTEGER NOT NULL,
 used INTEGER, customer TEXT REFERENCES customers(id), revoked INTEGER
) STRICT;
CREATE INDEX redeemed ON vouchers(used);
CREATE TABLE failed_codes(customer TEXT REFERENCES customers(id), at INTEGER NOT NULL) STRICT;
CREATE INDEX failed_at ON failed_codes(at);
CREATE TABLE audit (
 id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL,
 detail TEXT NOT NULL, client INTEGER REFERENCES bandwidth(client)
) STRICT;
ALTER TABLE customers ADD COLUMN alias TEXT NOT NULL DEFAULT '';
ALTER TABLE batches ADD COLUMN source TEXT NOT NULL DEFAULT 'simulator';
CREATE INDEX receipt_time ON receipts(created);
CREATE INDEX batch_receipt ON batches(spent_on);
PRAGMA user_version=3;
