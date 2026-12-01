(() => {
  const app = document.querySelector(".app.split");
  if (!app) return;
  const wide = matchMedia("(min-width:1024px)");

  const book = () => {
    const form = app.querySelector(".index form.searchbar");
    return form ? form.getAttribute("action") : null;
  };

  // As the router tells them apart: only `/nb/<book>/n/<id>` names a note. The
  // address says so before the classes do, which wait for the answer.
  const noted = () => /\/n\/[^/]+$/.test(location.pathname);

  const show = (note) => {
    app.classList.toggle("at-note", note);
    app.classList.toggle("at-list", !note);
  };

  // A pane is aria-busy while its answer is on the way. The
  // stylesheet draws that only after 150ms, so a fast answer shows nothing.
  const busy = (selector, on) => {
    const pane = app.querySelector(selector);
    if (!pane) return;
    if (on) pane.setAttribute("aria-busy", "true");
    else pane.removeAttribute("aria-busy");
  };

  // An answer that a later press has overtaken is dropped. Without
  // this, two quick presses could leave the first note under the second
  // note's address.
  let turn = 0;

  // The query of the rows on screen, so back knows when to ask for others, and a
  // count of requests for them, so a later one overtakes an earlier.
  let listed = location.search;
  let asks = 0;

  // The path the reading pane was fetched for.
  let shown = location.pathname;

  // The address the screen answers to, fragment left out. A press on a footnote
  // moves only the fragment and fires `popstate` all the same, by which time the
  // browser has scrolled; asking again would replace the element it scrolled to.
  let answered = location.pathname + location.search;
  const push = (href) => {
    history.pushState(null, "", href);
    answered = location.pathname + location.search;
  };

  // A region of the page at this address, parsed; null when it cannot be had.
  const ask = async (where, region) => {
    try {
      const answer = await fetch(where, {
        headers: { accept: "text/html", "x-noda-fragment": region },
      });
      if (!answer.ok) return null;
      return new DOMParser().parseFromString(await answer.text(), "text/html");
    } catch {
      return null;
    }
  };

  let asking = false;
  const bring = async () => {
    if (!wide.matches || !app.classList.contains("at-note")) return;
    app.classList.add("indexed");
    const box = app.querySelector(".index main.rows");
    if (!box || box.firstElementChild || asking || !book()) return;
    asking = true;
    const search = location.search;
    const sent = await ask(book() + search, "index");
    asking = false;
    // A column that never arrives is the scriptless layout, which works.
    if (!sent || box.firstElementChild) return;
    // A search sent meanwhile: these rows answer the address it replaced.
    if (search !== location.search) return bring();
    // A page loaded on its note was sent with an empty field: the address's
    // search goes into it, unless something has been typed meanwhile.
    const field = app.querySelector(".index form.searchbar input[name=q]");
    const typed = !!field && !!field.value;
    column(sent, search, !typed);
    // What was typed had no rows to filter until now.
    if (typed) field.dispatchEvent(new Event("input", { bubbles: true }));
  };

  // The index column, as the server now has it. The input is never replaced,
  // only what follows it: it may hold a cursor, and `LISTING` listens to it.
  //
  // `retype`: the server may set the field — true when the address changed
  // under the reader, false when they just typed, so keystrokes made in flight
  // survive.
  const column = (sent, search, retype) => {
    const box = app.querySelector(".index main.rows");
    const rows = sent.querySelector("main.rows");
    if (!box || !rows) return false;
    // A pressed order chip is replaced with the rest of the form and
    // the focus went with it. It goes back on the chip in the same place.
    const chips = () => [...app.querySelectorAll(".index .sortbar a")];
    const held = chips().indexOf(document.activeElement);
    box.replaceChildren(...rows.childNodes);
    listed = search;

    const here = app.querySelector(".index .topbar .count");
    const count = sent.querySelector(".index .topbar .count");
    if (here && count) here.textContent = count.textContent;

    const form = app.querySelector(".index form.searchbar");
    const said = sent.querySelector("form.searchbar");
    const field = form && form.querySelector("input[name=q]");
    const asked = said && said.querySelector("input[name=q]");
    if (field && asked) {
      if (retype) field.value = asked.value;
      const rest = [...said.childNodes];
      const at = rest.indexOf(asked);
      while (field.nextSibling) field.nextSibling.remove();
      form.append(...rest.slice(at + 1));
    }
    if (held >= 0 && chips()[held]) chips()[held].focus();

    mark();
    // New elements; the filter holds the old ones.
    app.dispatchEvent(new CustomEvent("noda:rows"));
    return true;
  };

  // Off the address, so it is right after a swap and after a hard load. The
  // row's `pathname`, not its `href` attribute: the attribute holds the
  // notebook's name as written, and the address is percent-encoded.
  //
  // Beside a note the order chips and "Clear the search", sent as the listing's,
  // are pointed at it too: a press, in this tab or a new one, keeps the note.
  const mark = () => {
    const at = location.pathname;
    for (const row of app.querySelectorAll(".index main.rows a.row")) {
      row.classList.toggle("here", row.pathname === at);
    }
    if (!noted()) return;
    const links = app.querySelectorAll(".index .sortbar a, .index main.rows .empty a");
    for (const link of links) link.pathname = at;
  };

  // The address is pushed on the press, before the fetch, as a navigation
  // would: otherwise back pressed mid-flight skips past this page and out of
  // the notebook. Failures therefore `replace`, the entry being there already.
  const swap = async (href, pushing = true) => {
    if (pushing) push(href);
    // The row is marked on the press, not on the answer, and the
    // note on screen stays until the next one has arrived whole.
    const mine = ++turn;
    mark();
    // An order still on its way has just been overtaken and its answer will be
    // dropped, so nothing else would take its mark off.
    busy(".pane.index", false);
    busy(".pane.read", true);
    let text;
    try {
      const answer = await fetch(href, {
        headers: { accept: "text/html", "x-noda-fragment": "read" },
      });
      if (!answer.ok) return location.replace(href);
      text = await answer.text();
    } catch {
      return location.replace(href);
    }
    if (mine !== turn) return;
    const sent = new DOMParser().parseFromString(text, "text/html");
    const next = sent.querySelector(".pane.read");
    if (!next) return location.replace(href);
    app.querySelector(".pane.read").replaceWith(next);
    shown = location.pathname;
    document.title = sent.title;
    show(true);
    mark();
    // The pane is a new element, so `BESIDE` and `STAMPS` must look again.
    app.dispatchEvent(new CustomEvent("noda:read"));
  };

  // Both panes in one round trip, so the screen never half-arrives.
  const screen = async (href) => {
    const mine = ++turn;
    const search = location.search;
    // An order still on its way has just been overtaken.
    busy(".pane.index", false);
    let text;
    try {
      const answer = await fetch(href, {
        headers: { accept: "text/html", "x-noda-fragment": "screen" },
      });
      if (!answer.ok) return location.reload();
      text = await answer.text();
    } catch {
      // A reload asks the same question the scriptless way.
      return location.reload();
    }
    if (mine !== turn) return;
    const sent = new DOMParser().parseFromString(text, "text/html");
    const read = sent.querySelector(".pane.read");
    if (!read || !column(sent, search, true)) return location.reload();
    shown = location.pathname;
    app.querySelector(".pane.read").replaceWith(read);
    document.title = sent.title;
    show(false);
    mark();
    app.dispatchEvent(new CustomEvent("noda:read"));
  };

  // A newer copy of the page being read keeps the reader's place; another page,
  // one whose own answer was overtaken, starts at its top.
  const place = (sent) => {
    const next = sent.querySelector(".pane.read");
    if (!next) return;
    if (shown === location.pathname) {
      app.dispatchEvent(new CustomEvent("noda:reread", { detail: next }));
      return;
    }
    shown = location.pathname;
    app.querySelector(".pane.read").replaceWith(next);
    document.title = sent.title;
    app.dispatchEvent(new CustomEvent("noda:read"));
  };

  // Sending the search and choosing an order. The rows change and what is being
  // read stays, under an address with the new query. That is asked for again when
  // its links are on screen to carry the query: the open note, or, wide, the
  // front page. Pushes first for `swap`'s reason; failures go where a scriptless
  // press would.
  const relist = async (search) => {
    const onNote = noted();
    const rows = book() + search;
    const where = onNote ? location.pathname + search : rows;
    push(where);
    asks++;
    const mine = ++turn;
    // The same, for a note still on its way.
    busy(".pane.read", false);
    busy(".pane.index", true);
    const [list, note] = await Promise.all([
      ask(rows, !onNote && wide.matches ? "screen" : "index"),
      onNote ? ask(where, "read") : null,
    ]);
    if (mine !== turn) return;
    busy(".pane.index", false);
    const read = onNote ? note : list;
    // `false`: keep keystrokes typed in flight; an order press leaves the field.
    if (!read || !list || !column(list, search, false)) return location.replace(where);
    show(onNote);
    place(read);
  };

  // The rows alone, for the address as it is. A failure leaves them as they are:
  // stale, not wrong about the note.
  const refresh = async (retype) => {
    const mine = ++asks;
    const search = location.search;
    const sent = await ask(book() + search, "index");
    if (sent && mine === asks && search === location.search) column(sent, search, retype);
  };

  // The note on screen, read again for the address as it is: its links change
  // and the reader stays where they were.
  const renew = async () => {
    const mine = ++turn;
    const where = location.pathname + location.search;
    mark();
    busy(".pane.index", false);
    busy(".pane.read", false);
    const sent = await ask(where, "read");
    if (mine !== turn) return;
    if (!sent) return location.replace(where);
    show(true);
    place(sent);
  };

  // A write made in place (a pin) can reorder the rows. The note is read again
  // when the write's answer found its pane gone (sending.js says so), or when
  // another answer, perhaps from before the write, is still on its way.
  app.addEventListener("noda:stale", (event) => {
    if (!book()) return;
    if (app.classList.contains("indexed")) refresh(false);
    const coming = app.querySelector(".pane[aria-busy]");
    if (noted() && (event.detail || coming)) renew();
  });

  app.addEventListener("submit", (event) => {
    if (event.defaultPrevented) return;
    const form = event.target.closest(".index form.searchbar");
    if (!form || !book() || !form.querySelector("input[name=q]")) return;
    event.preventDefault();
    // Every field, as the form would submit: it also holds the order, which a
    // URL built from `q` alone would silently drop. An empty search is left out
    // of the address, as a default order is.
    // Until the column arrives a note page's form holds no order; the address
    // does.
    const arrived = app.querySelector(".index main.rows").firstElementChild;
    const fields = new URLSearchParams(arrived ? "" : location.search);
    for (const [name, value] of new FormData(form)) fields.set(name, value);
    if (!fields.get("q")) fields.delete("q");
    const query = String(fields);
    relist(query && "?" + query);
  });

  // The order chips, and "Clear the search".
  app.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;
    const link = event.target.closest(
      ".index form.searchbar .sortbar a,.index main.rows .empty a");
    if (!link || !book()) return;
    event.preventDefault();
    if (link.closest(".empty")) {
      // The rows' answer leaves the field as it is, so it is emptied here.
      const field = app.querySelector(".index form.searchbar input[name=q]");
      field.value = "";
      field.dispatchEvent(new Event("input", { bubbles: true }));
      // A search only typed was never asked of the server.
      if (!new URLSearchParams(location.search).get("q")) return;
    }
    relist(link.search);
  });

  app.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;
    // The margin note's links are rows too, so they swap as well.
    const row = event.target.closest(".index main.rows a.row,.read .beside .mini");
    if (!row || !wide.matches) return;
    const href = row.getAttribute("href");
    if (!href) return;
    event.preventDefault();
    swap(href);
  });

  // Back puts on screen what the address names, without a reload.
  addEventListener("popstate", () => {
    const now = location.pathname + location.search;
    if (now === answered) return;
    answered = now;
    // Below the breakpoint nothing was pushed, so this history is not ours.
    if (!wide.matches) return location.reload();
    asks++;
    const where = location.pathname + location.search;
    if (!noted()) return screen(where);
    if (location.pathname === shown) renew();
    else swap(where, false);
    // The rows beside it, when the address asks for another listing.
    if (location.search !== listed) refresh(true);
  });

  wide.addEventListener("change", bring);
  bring();
  mark();
})();
