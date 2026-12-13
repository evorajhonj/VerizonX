package portal

import (
	"embed"
	"fmt"
	"html/template"
)

//go:embed index.html admin/index.html admin/login.html
var pages embed.FS

//go:embed css/*.css js/*.js admin/*.js admin/*.css assets/*.woff2 assets/*.svg assets/OFL.txt
var Assets embed.FS

func duration(m int) string {
	switch {
	case m == 1:
		return "1 minute"
	case m < 60:
		return fmt.Sprintf("%d minutes", m)
	case m == 60:
		return "1 hour"
	case m == 1440:
		return "1 day"
	case m%1440 == 0:
		return fmt.Sprintf("%d days", m/1440)
	case m%60 == 0:
		return fmt.Sprintf("%d hours", m/60)
	default:
		return fmt.Sprintf("%dh %dm", m/60, m%60)
	}
}

var (
	Client = template.Must(template.New("index.html").Funcs(template.FuncMap{"duration": duration}).ParseFS(pages, "index.html"))
	Admin  = template.Must(template.ParseFS(pages, "admin/index.html"))
	Login  = template.Must(template.ParseFS(pages, "admin/login.html"))
)
