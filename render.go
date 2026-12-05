package main

import (
	"html/template"
	"net/http"
	"net/url"
	"strings"
)

type View struct {
	Name        string
	Title       string
	Description string
	Canonical   string
	Image       string
	Noindex     bool
	Head        template.HTML
	Preview     bool
	Status      int
	Menus       Menus
	Page        ContentPage
	Sent        string
	Year        int
	CSS         template.CSS
}

func PageView(name, origin string, req Request, menus Menus, p ContentPage, found, preview bool, year int) View {
	site := pick(strings.TrimSpace(menus.Name) != "", strings.TrimSpace(menus.Name), name)
	v := View{Name: site, Menus: menus, Page: p, Preview: preview, Year: year, Status: http.StatusOK, Canonical: origin + req.Path, Sent: sentOf(req.Query)}
	if !found {
		v.Status, v.Title, v.Noindex = http.StatusNotFound, "Not found | "+site, true
		return v
	}
	v.Title = PageTitle(p, site)
	v.Description = p.Description
	v.Image = AsMedia(p.Image).URL
	v.Noindex = p.Noindex || preview
	// doctor: allow W097
	v.Head = template.HTML(p.Head) //nolint:gosec
	return v
}

func sentOf(query string) string {
	q, _ := url.ParseQuery(query)
	return q.Get("sent")
}
