package models

import (
	"gorm.io/gorm"
)

type TblUsers struct {
	gorm.Model
	Username string `gorm:"column:username;size:30;not null"`
	Password string `gorm:"column:password;size:120;not null"`
	Status   bool   `gorm:"column:status;not null;default:true"`
}

func (TblUsers) TableName() string { return "tbl_users" }

type TblRates struct {
	gorm.Model
	Pulses         int    `gorm:"column:pulses;not null"`
	Amount         int    `gorm:"column:amount;not null"`
	Time           int    `gorm:"column:time;not null"`
	Expiry         int    `gorm:"column:expiry;not null"`
	Note           string `gorm:"column:note;size:255;not null"`
	TMinutes       int    `gorm:"column:tminutes;default:0"`
	THours         int    `gorm:"column:thours;default:0"`
	TDays          int    `gorm:"column:tdays;default:0"`
	PauseTime      int    `gorm:"column:pausetime;default:0"`
	PauseTimeLimit int    `gorm:"column:pausetimelimit;default:0"`
	Upload         int    `gorm:"column:upload;default:0"`
	Download       int    `gorm:"column:download;default:0"`
}

func (TblRates) TableName() string { return "tbl_rates" }

type TblVouchers struct {
	gorm.Model
	TransDate   string  `gorm:"column:transdate;size:10;not null"`
	TransTime   string  `gorm:"column:transtime;size:8;not null"`
	UnixTime    int64   `gorm:"column:unixtime;not null"`
	MAC         string  `gorm:"column:mac;size:64;not null"`
	IP          string  `gorm:"column:ip;size:32;not null"`
	VCode       string  `gorm:"column:vcode;size:15;not null"`
	Amount      float64 `gorm:"column:amount;not null"`
	Minutes     int     `gorm:"column:minutes;not null"`
	Status      int     `gorm:"column:status;not null"`
	DataCap     int64   `gorm:"column:datacap;default:500000000"`
	Upload      int     `gorm:"column:upload;not null"`
	Download    int     `gorm:"column:download;not null"`
	Expiry      int     `gorm:"column:expiry;default:5"`
	Detect      int     `gorm:"column:detect;not null"`
	Hash        string  `gorm:"column:hash;size:255;default:FXQYI"`
	ShVouchers  int     `gorm:"column:shvouchers;default:1"`
	EndTime     int     `gorm:"column:endtime;default:1"`
	TShVouchers int     `gorm:"column:tshvouchers;default:1"`
	TimeUsed    int     `gorm:"column:timeused;default:0"`
	Trig        int     `gorm:"column:trig;default:0"`
	PauseTime   int     `gorm:"column:pausetime;default:0"`
}

func (TblVouchers) TableName() string { return "tbl_vouchers" }

type TblInsertCoins struct {
	gorm.Model
	TransDate  string `gorm:"column:transdate;size:10;not null"`
	TransTime  string `gorm:"column:transtime;size:8;not null"`
	UnixTime   int64  `gorm:"column:unixtime;not null"`
	MAC        string `gorm:"column:mac;size:60;not null"`
	IP         string `gorm:"column:ip;size:30;not null"`
	DeviceInfo string `gorm:"column:deviceinfo;size:60;not null"`
	Pulses     int    `gorm:"column:pulses;not null"`
	CoinAmt    int    `gorm:"column:coinamt;not null"`
	Minutes    int    `gorm:"column:minutes;not null"`
	TransType  int    `gorm:"column:transtype;default:1"`
	Seen       int    `gorm:"column:seen;default:0"`
	Status     int    `gorm:"column:status;default:0"`
	AddOnline  string `gorm:"column:addonline;size:255;default:0"`
}

func (TblInsertCoins) TableName() string { return "tbl_insertcoins" }

type TblPausedSessions struct {
	gorm.Model
	TransDate string `gorm:"column:transdate;size:10;not null"`
	TransTime string `gorm:"column:transtime;size:8;not null"`
	UnixTime  int64  `gorm:"column:unixtime;not null"`
	IP        string `gorm:"column:ip;size:30"`
	MAC       string `gorm:"column:mac;size:30;not null"`
	Remaining int    `gorm:"column:remaining;default:0"`
	Seen      int    `gorm:"column:seen;default:0"`
	Status    int    `gorm:"column:status"`
}

func (TblPausedSessions) TableName() string { return "tbl_pausedsessions" }

type TblMacControl struct {
	gorm.Model
	MAC      string `gorm:"column:mac;size:30;not null"`
	Upload   int    `gorm:"column:upload"`
	Download int    `gorm:"column:download"`
	Function int    `gorm:"column:function;not null"`
	Status   int    `gorm:"column:status;default:1"`
	Note     string `gorm:"column:note;size:255"`
}

func (TblMacControl) TableName() string { return "tbl_maccontrol" }

type TblBlockedSites struct {
	gorm.Model
	IPAdd    string `gorm:"column:ipadd;size:120;not null"`
	SiteName string `gorm:"column:sitename;size:1024;not null"`
	Status   int    `gorm:"column:status;not null;default:1"`
}

func (TblBlockedSites) TableName() string { return "tbl_blockedsites" }

type TblWalledGarden struct {
	gorm.Model
	Website string `gorm:"column:website;size:120;not null;default:''"`
	Trig    string `gorm:"column:trig;size:30;not null;default:''"`
	Ports   string `gorm:"column:ports;size:255;not null;default:''"`
}

func (TblWalledGarden) TableName() string { return "tbl_walled_garden" }

type TblSettings struct {
	gorm.Model
	CoinBounceTime     int    `gorm:"column:coinbouncetime;default:50"`
	SerialMode         int    `gorm:"column:serial_mode;default:0"`
	SerialPorts        string `gorm:"column:serial_ports;default:/dev/ttyACM0"`
	TrafficShaping     int    `gorm:"column:trafficshaping;default:1"`
	PortPrioMbps       int    `gorm:"column:portpriospeedmbps;default:50"`
	CurrencySymbol     string `gorm:"column:currencysymbol;default:₱"`
	Title              string
	PortalAnnouncement string `gorm:"column:portalannouncement"`
	PortalBackground   string `gorm:"column:portalbackground"`
	Timezone           string `gorm:"column:timezone"`
	MainVendo          int    `gorm:"column:mainvendo"`
	EnterVoucher       int    `gorm:"column:entervoucher"`
	InsertWindowTime   int    `gorm:"column:insertwindowtime"`
	InsertCoin         string `gorm:"column:insertcoin"`
	ViewRates          string `gorm:"column:viewrates"`
	PauseTime          int    `gorm:"column:pausetime"`
	PauseTimeLimit     int    `gorm:"column:pausetimelimit"`
	TimeSessionMerge   int    `gorm:"column:timesessionmerge"`
	SliderInterval     int    `gorm:"column:banner_slider_interval"`
	SliderActive       int    `gorm:"column:banner_slider_active"`
}

func (TblSettings) TableName() string { return "tbl_settings" }

type Banner struct {
	gorm.Model
	URL    string `gorm:"column:url" json:"url"`
	Active int    `gorm:"column:is_active"`
}

func (Banner) TableName() string { return "tbl_banner" }

func ActiveSessions(db *gorm.DB) ([]TblPausedSessions, error) {
	var rows []TblPausedSessions
	err := db.Where("status=0 AND remaining>0").Find(&rows).Error
	return rows, err
}

func MACRules(db *gorm.DB) ([]TblMacControl, error) {
	var rows []TblMacControl
	err := db.Where("status=1").Find(&rows).Error
	return rows, err
}

func Garden(db *gorm.DB) ([]TblWalledGarden, error) {
	var rows []TblWalledGarden
	err := db.Find(&rows).Error
	return rows, err
}

func BlockedSites(db *gorm.DB) ([]TblBlockedSites, error) {
	var rows []TblBlockedSites
	err := db.Where("status=1").Find(&rows).Error
	return rows, err
}
