package web

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/henry40408/noda/internal/cmd"
	"github.com/henry40408/noda/internal/notebook"
)

func TestAViewIsReadFromTheAddressAndWrittenOneWay(t *testing.T) {
	for _, c := range []struct{ name, raw, want string }{
		{"nothing is asked", "", ""},
		{"a default writes nothing", "q=&sort=slug&r=", ""},
		{"all three", "q=tag%3Awork+budget&sort=updated&r=1", "?q=tag%3Awork%20budget&sort=updated&r=1"},
		{"any spelling comes out as one", "r=on&sort=title&q=a", "?q=a&sort=title&r=1"},
		{"an unknown order is the default", "sort=nonsense", ""},
		{"a reversal alone", "r=1", "?r=1"},
		{"what the listing does not read is dropped", "q=a&utm=x", "?q=a"},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := viewOf(c.raw).asked(); got != c.want {
				t.Errorf("got %q, want %q", got, c.want)
			}
		})
	}
}

func TestListingRowsCarryTheViewAndClearingKeepsTheOrder(t *testing.T) {
	list := listingOf([]Row{{ID: "01abc234", Title: "t"}}, "zz", Order{Sort: cmd.SortUpdated})
	shows(t, ListingPane(list),
		`href="/nb/work/n/01abc234?q=zz&amp;sort=updated">`,
		`<a href="/nb/work?sort=updated">Clear the search</a>`)
}

func TestANoteCarriesTheViewItWasOpenedFrom(t *testing.T) {
	reading := aReading()
	reading.View = View{Typed: "tag:ops", Order: Order{Sort: cmd.SortUpdated, Reversed: true}}
	reading.LinkedFrom = someRows[:1]
	const carried = "?q=tag%3Aops&amp;sort=updated&amp;r=1"
	const at = "/nb/work/n/01abc234"
	shows(t, NotePane("work", reading),
		`<a class="back" href="/nb/work`+carried+`" aria-label="Back to work"`,
		`<a href="`+at+`/edit`+carried+`"`,
		`<a href="`+at+`/tags`+carried+`"`,
		`<a href="`+at+`/rename`+carried+`"`,
		`<a href="`+at+`/delete`+carried+`"`,
		`action="`+at+`/pin`+carried+`"`,
		`<a class="mini h10" href="/nb/work/n/01abc234`+carried+`">`,
		// A tag takes the search's place and keeps the order.
		`<a class="tag" href="/nb/work?q=tag%3Awork&amp;sort=updated&amp;r=1">work</a>`)
	reading.Pinned = true
	shows(t, NotePane("work", reading), `action="`+at+`/unpin`+carried+`"`)
}

func TestFormsHandTheViewBack(t *testing.T) {
	about := About{ID: "01abc234", Slug: "s", Title: "T", View: View{Typed: "a", Order: Order{Sort: cmd.SortTitle}}}
	const carried = "?q=a&amp;sort=title"
	const at = "/nb/work/n/01abc234"
	for name, c := range map[string]struct{ page, tail string }{
		"editing":    {Editing(Edit{Book: "work", About: about}), "/edit"},
		"clashed":    {Clashed(Clash{Book: "work", About: about}), "/edit"},
		"conflicted": {Conflicted("work", about, "m", "n"), "/edit"},
		"renaming":   {Renaming("work", about, "t", nil), "/rename"},
		"tagging":    {Tagging("work", about, nil, nil), "/tags"},
		"deleting":   {Deleting("work", about), "/delete"},
	} {
		t.Run(name, func(t *testing.T) {
			shows(t, c.page,
				`action="`+at+c.tail+carried+`"`,
				`<a class="back" href="`+at+carried+`"`,
				`<a class="button" href="`+at+carried+`"`)
		})
	}
}

func TestALinkToANoteCarriesTheViewAndNothingElseDoes(t *testing.T) {
	where := AroundOf("work", []Named{{ID: "01abc234", Slug: "a"}})
	where.View = View{Typed: "a b", Order: Order{Sort: cmd.SortTitle}}
	got := Body("[x](01abc234-a.md) [f](plan.pdf) [h](#top)", where)
	shows(t, got,
		`href="/nb/work/n/01abc234?q=a%20b&amp;sort=title">x</a>`,
		`href="/nb/work/f/plan.pdf"`,
		`href="#top"`)
}

// asked is a view in an address, and written the same in a page's attribute.
const (
	asked   = "?q=budget&sort=updated"
	written = "?q=budget&amp;sort=updated"
)

func TestWhatIsAskedOfTheListingFollowsIntoANote(t *testing.T) {
	site := serving(t)
	id := site.idOf("budget-review")
	at := "/nb/default/n/" + id
	shows(t, site.get("/nb/default"+asked).body, `href="`+at+written+`"`)
	shows(t, site.get(at+asked).body, `href="/nb/default`+written+`"`, `href="`+at+`/edit`+written+`"`)
	for _, tail := range []string{"/edit", "/rename", "/tags", "/delete"} {
		shows(t, site.get(at+tail+asked).body, `action="`+at+tail+written+`"`)
	}
	moved := site.get("/nb/default/n/budget-review/edit" + asked)
	if got := moved.header.Get("Location"); got != at+"/edit"+asked {
		t.Errorf("a slug redirects to %q", got)
	}
}

func TestAWriteComesBackToTheNoteAsItWasBeingRead(t *testing.T) {
	site := serving(t)
	id := site.idOf("budget-review")
	at := "/nb/default/n/" + id
	for _, c := range []struct {
		tail  string
		pairs []string
	}{
		{"/pin", nil},
		{"/unpin", nil},
		{"/tags", nil},
		{"/tags", []string{"add", "q3"}},
		{"/rename", []string{"title", "Budget again"}},
	} {
		got := site.post(at+c.tail+asked, c.pairs...)
		if got.status != 303 || got.header.Get("Location") != at+asked {
			t.Errorf("%s %v: %d %q", c.tail, c.pairs, got.status, got.header.Get("Location"))
		}
	}
	fingerprint := site.fingerprintOn(at + "/edit" + asked)
	saved := site.post(at+"/edit"+asked, "body", "new text", "fingerprint", fingerprint)
	if saved.status != 303 || saved.header.Get("Location") != at+asked {
		t.Errorf("edit: %d %q", saved.status, saved.header.Get("Location"))
	}
	// Refused: the form comes back still carrying it.
	refused := site.post(at+"/rename"+asked, "title", "")
	shows(t, refused.body, `action="`+at+`/rename`+written+`"`)
	gone := site.post(at + "/delete" + asked)
	if gone.status != 303 || gone.header.Get("Location") != "/nb/default"+asked {
		t.Errorf("delete: %d %q", gone.status, gone.header.Get("Location"))
	}
}

func TestLinksInABodyAndTheFrontPageCarryTheView(t *testing.T) {
	site := serving(t)
	id := site.idOf("budget-review")
	link := `<a class="note ` + hueClass(id) + `" href="/nb/default/n/` + id + written + `">`
	made := site.post("/nb/default/new", "title", "Pointer", "body", "[there]("+id+"-budget-review.md)")
	shows(t, site.get(made.header.Get("Location")+asked).body, link)
	front := filepath.Join(filepath.Dir(site.notePath("budget-review")), notebook.ReadmeFile)
	if err := os.WriteFile(front, []byte("[there]("+id+"-budget-review.md)\n"), 0o666); err != nil {
		t.Fatal(err)
	}
	shows(t, site.get("/nb/default"+asked).body, link)
}
