PRAGMA user_version = 1;

CREATE TABLE tbl_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    title TEXT, portalannouncement TEXT, portalbackground TEXT, timezone TEXT, currencysymbol TEXT,
    mainvendo INTEGER, insertcoin TEXT, insertwindowtime INTEGER, viewrates TEXT, entervoucher INTEGER,
    pausetime INTEGER, pausetimelimit INTEGER, timesessionmerge INTEGER DEFAULT 1,
    coinbouncetime INTEGER DEFAULT 40, serial_mode INTEGER DEFAULT 0, serial_ports TEXT DEFAULT '/dev/ttyUSB0',
    trafficshaping INTEGER DEFAULT 1, portpriospeedmbps INTEGER DEFAULT 50,
    banner_slider_interval INTEGER DEFAULT 5, banner_slider_active INTEGER DEFAULT 0
);

CREATE TABLE tbl_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    pulses INTEGER NOT NULL, amount INTEGER NOT NULL, time INTEGER NOT NULL, expiry INTEGER, note TEXT,
    tminutes INTEGER, thours INTEGER, tdays INTEGER, pausetime INTEGER, pausetimelimit INTEGER,
    upload INTEGER, download INTEGER
);

CREATE TABLE tbl_pausedsessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    transdate TEXT, transtime TEXT, unixtime INTEGER, ip TEXT, mac TEXT NOT NULL,
    remaining INTEGER NOT NULL DEFAULT 0 CHECK(remaining >= 0), seen INTEGER, status INTEGER DEFAULT 0
);

CREATE TABLE tbl_insertcoins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    transdate TEXT, transtime TEXT, unixtime INTEGER, mac TEXT, ip TEXT, deviceinfo TEXT,
    pulses INTEGER, coinamt INTEGER, minutes INTEGER, transtype INTEGER, seen INTEGER, status INTEGER, addonline TEXT
);

CREATE TABLE tbl_vouchers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    transdate TEXT, transtime TEXT, unixtime INTEGER, mac TEXT, ip TEXT, vcode TEXT NOT NULL,
    amount REAL, minutes INTEGER, status INTEGER DEFAULT 0, datacap INTEGER, upload INTEGER, download INTEGER,
    expiry INTEGER, detect INTEGER, hash TEXT, shvouchers INTEGER, endtime INTEGER, tshvouchers INTEGER,
    timeused INTEGER, trig INTEGER, pausetime INTEGER
);

CREATE TABLE tbl_maccontrol (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    mac TEXT, upload INTEGER, download INTEGER, function INTEGER, status INTEGER, note TEXT
);

CREATE TABLE tbl_blockedsites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    ipadd TEXT, sitename TEXT, status INTEGER
);

CREATE TABLE tbl_walled_garden (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    website TEXT, trig TEXT, ports TEXT
);

CREATE TABLE tbl_banner (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    url TEXT, is_active INTEGER, "order" INTEGER DEFAULT 0
);

CREATE TABLE tbl_debug (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    transdate TEXT, transtime TEXT, msg TEXT
);

CREATE TABLE tbl_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    mac TEXT, checking INTEGER DEFAULT 0
);

CREATE TABLE tbl_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME, updated_at DATETIME, deleted_at DATETIME,
    username TEXT, password TEXT, status INTEGER
);

CREATE UNIQUE INDEX session_device ON tbl_pausedsessions(lower(mac)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX voucher_code ON tbl_vouchers(upper(vcode)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX rate_pulses ON tbl_rates(pulses) WHERE deleted_at IS NULL;
CREATE INDEX device_rules ON tbl_maccontrol(lower(mac)) WHERE deleted_at IS NULL;
CREATE INDEX transaction_device ON tbl_transactions(lower(mac)) WHERE deleted_at IS NULL;
CREATE INDEX coin_date ON tbl_insertcoins(transdate) WHERE deleted_at IS NULL;
CREATE INDEX voucher_date ON tbl_vouchers(transdate) WHERE status=1 AND deleted_at IS NULL;
