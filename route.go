package main

import (
	"net/url"
	"regexp"
	"strings"
)

type Request struct {
	Method  string
	Path    string
	Query   string
	Headers map[string]string
}

type Kind int

const (
	Health Kind = iota
	Form
	Go
	Editor
	Moved
	Static
	Sitemap
	Robots
	Page
)

type Action struct {
	Kind     Kind
	Location string
	Form     string
	Moved    Redirect
	File     StaticFile
}

type Site struct {
	Redirects []Redirect
	Sitemaps  []string
	Public    string
	Has       func(file string) bool
}

var (
	editorPath = regexp.MustCompile(`^/cms(/|$)`)
	adminPath  = regexp.MustCompile(`^/app(/|$)`)
	formPath   = regexp.MustCompile(`^/forms/([a-z0-9-]{1,40})$`)
)

func Decide(s Site, r Request) Action {
	read := r.Method == "GET" || r.Method == "HEAD"
	staff := IsStaff(r.Headers)
	switch {
	case r.Path == "/health/ready" || r.Path == "/health":
		return Action{Kind: Health}
	case FormName(r.Path) != "" && r.Method == "POST":
		return Action{Kind: Form, Form: FormName(r.Path)}
	case adminPath.MatchString(r.Path):
		return Action{Kind: Go, Location: pick(staff, "/cms", SignIn("/cms"))}
	case editorPath.MatchString(r.Path):
		return Action{Kind: Editor}
	}
	if !read {
		return Action{Kind: Page}
	}
	if m, ok := RedirectFor(s.Redirects, r.Path, r.Query); ok {
		return Action{Kind: Moved, Moved: m}
	}
	if f, ok := StaticFileFor(s.Public, r.Path); ok && s.Has(f.File) {
		return Action{Kind: Static, File: f}
	}
	switch {
	case IsSitemap(s.Sitemaps, r.Path):
		return Action{Kind: Sitemap}
	case r.Path == "/robots.txt":
		return Action{Kind: Robots}
	}
	return Action{Kind: Page}
}

func IsStaff(h map[string]string) bool {
	return h["x-whisk-audience"] == "team" && h["x-whisk-user-id"] != "" && h["x-whisk-email"] != "" &&
		some(fields(h["x-whisk-roles"]), func(r string) bool { return r != "guest" })
}

func SignIn(u string) string { return "/.whisk/login?return=" + url.QueryEscape(u) }

func FormName(path string) string {
	if m := formPath.FindStringSubmatch(path); m != nil {
		return m[1]
	}
	return ""
}

func fields(list string) []string {
	return filter(mapOf(strings.Split(list, ","), strings.TrimSpace), func(s string) bool { return s != "" })
}

func RobotsTxt(origin, own string) string {
	if strings.TrimSpace(own) != "" {
		return own
	}
	return "User-agent: *\nDisallow: /app\nDisallow: /cms\n\nSitemap: " + origin + "/sitemap.xml\n"
}
