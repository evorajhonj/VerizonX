-- v2 lab only. Financial records here represent simulated input.
CREATE TABLE owner (
 id INTEGER PRIMARY KEY CHECK(id=1), username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL
) STRICT;
CREATE TABLE logins (
 digest TEXT PRIMARY KEY, expires INTEGER NOT NULL
) STRICT;
CREATE TABLE attempts (at INTEGER NOT NULL) STRICT;
CREATE TABLE stations (id INTEGER PRIMARY KEY, name TEXT NOT NULL) STRICT;
INSERT INTO stations VALUES(1,'Main vendo');
CREATE TABLE customers (
 id TEXT PRIMARY KEY, remaining INTEGER NOT NULL DEFAULT 0 CHECK(remaining>=0),
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)), checkpoint INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE leases (
 id TEXT PRIMARY KEY, station INTEGER NOT NULL REFERENCES stations(id),
 customer TEXT NOT NULL REFERENCES customers(id), started INTEGER NOT NULL, deadline INTEGER NOT NULL,
 closed INTEGER, outcome TEXT CHECK(outcome IN ('empty','saved','paid','restart')),
 rate_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE UNIQUE INDEX occupied ON leases(station) WHERE closed IS NULL;
CREATE UNIQUE INDEX one_at_time ON leases(customer) WHERE closed IS NULL;
CREATE INDEX recent ON leases(customer,outcome,closed);
CREATE TABLE receipts (
 lease TEXT PRIMARY KEY REFERENCES leases(id), customer TEXT NOT NULL REFERENCES customers(id),
 station INTEGER NOT NULL REFERENCES stations(id), cents INTEGER NOT NULL CHECK(cents>0),
 seconds INTEGER NOT NULL CHECK(seconds>0), created INTEGER NOT NULL
) STRICT;
CREATE INDEX sales ON receipts(customer,created);
CREATE TABLE batches (
 event TEXT PRIMARY KEY, lease TEXT NOT NULL REFERENCES leases(id), customer TEXT NOT NULL REFERENCES customers(id),
 station INTEGER NOT NULL REFERENCES stations(id), pulses INTEGER NOT NULL CHECK(pulses IN (1,5,10)),
 cents INTEGER NOT NULL CHECK(cents>0), seconds INTEGER NOT NULL CHECK(seconds>0), created INTEGER NOT NULL,
 spent_on TEXT REFERENCES receipts(lease)
) STRICT;
CREATE INDEX pending ON batches(customer,station) WHERE spent_on IS NULL;
CREATE INDEX lease_events ON batches(lease);
CREATE TABLE commands (
 customer TEXT NOT NULL REFERENCES customers(id), request TEXT NOT NULL, body TEXT NOT NULL, result TEXT NOT NULL,
 PRIMARY KEY(customer,request)
) STRICT;
PRAGMA user_version=1;
