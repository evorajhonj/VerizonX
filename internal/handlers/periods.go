package handlers

import (
	"time"
	"veritonfi/internal/config"
)

func monday(t time.Time) time.Time { return t.AddDate(0, 0, -(int(t.Weekday())+6)%7) }

func loadPeriods(out *sales, now time.Time) error {
	index := map[string][]*dailySale{}
	add := func(rows *[]dailySale, start time.Time, count, days, months int, prefix string) {
		*rows = make([]dailySale, count)
		for i := range *rows {
			key := start.AddDate(0, i*months, i*days).Format(time.DateOnly)
			row := &(*rows)[i]
			row.Date = key
			index[prefix+key] = append(index[prefix+key], row)
		}
	}
	first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location()).AddDate(0, -11, 0)
	add(&out.Daily, now.AddDate(0, 0, -29), 30, 1, 0, "d")
	add(&out.Weeks, monday(now).AddDate(0, 0, -49), 8, 7, 0, "w")
	add(&out.Months, first, 12, 0, 1, "m")
	var rows []dailySale
	start, end := first.Format(time.DateOnly), now.Format(time.DateOnly)
	err := config.DB.Raw(`WITH entries AS (
 SELECT transdate, coinamt AS coins, 0 AS vouchers FROM tbl_insertcoins
 WHERE deleted_at IS NULL AND transdate BETWEEN ? AND ?
 UNION ALL SELECT transdate, 0, amount FROM tbl_vouchers
 WHERE status=1 AND deleted_at IS NULL AND transdate BETWEEN ? AND ?)
 SELECT transdate AS date, sum(coins) AS coins, sum(vouchers) AS vouchers
 FROM entries GROUP BY transdate`, start, end, start, end).Scan(&rows).Error
	if err != nil {
		return err
	}
	for _, day := range rows {
		date, err := time.Parse(time.DateOnly, day.Date)
		if err != nil {
			continue
		}
		for _, key := range []string{"d" + day.Date, "w" + monday(date).Format(time.DateOnly), "m" + date.Format("2006-01") + "-01"} {
			for _, row := range index[key] {
				row.Coins += day.Coins
				row.Vouchers += day.Vouchers
			}
		}
	}
	return nil
}
