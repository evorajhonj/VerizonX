CREATE TABLE device_links (
 customer TEXT PRIMARY KEY REFERENCES customers(id),
 mac TEXT NOT NULL, ip TEXT NOT NULL, changed INTEGER NOT NULL
) STRICT;
CREATE TABLE restrictions (
 customer TEXT PRIMARY KEY REFERENCES customers(id),
 mac TEXT, created INTEGER NOT NULL, reason TEXT NOT NULL
) STRICT;
CREATE INDEX restricted_address ON restrictions(mac);
PRAGMA user_version=6;
