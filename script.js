/* DBPTZX AI – vanilla JS, no dependencies */
(function () {
  "use strict";

  /* ------------------------------------------------------------------
     Configuration
     NEWSLETTER_ENDPOINT: URL that accepts a POST with JSON {"email": "..."}
     (for example a Formspree, Buttondown or Web3Forms endpoint).
     While it is empty the newsletter section stays hidden, because a static
     site cannot store subscribers on its own.
  ------------------------------------------------------------------- */
  var NEWSLETTER_ENDPOINT = "";

  var DATA_URLS = ["tools.json", "data/tools.json"];   // tried in this order
  var PAGE_SIZE = 24;
  var HOME_ROW = 8;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var state = { q: "", cat: "all", price: "all", sort: "popular", flag: "", limit: PAGE_SIZE };
  var tools = [];
  var categories = [];
  var catById = {};

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function hostOf(url) {
    try { return new URL(url).hostname; } catch (e) { return ""; }
  }

  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }

  function scrollToEl(node) {
    if (node && node.scrollIntoView) node.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  var REDUCED = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function countUp(node, to) {
    if (!node) return;
    var fmt = function (v) { return Math.round(v).toLocaleString("en-US"); };
    if (REDUCED) { node.textContent = fmt(to); return; }
    var t0 = null, dur = 1600;
    function tick(t) {
      if (t0 === null) t0 = t;
      var p = Math.min(1, (t - t0) / dur);
      node.textContent = fmt(p === 1 ? to : to * (1 - Math.pow(2, -10 * p)));
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  var ARROW_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>';

  /* ---------- card ---------- */
  function makeLogo(tool) {
    var wrap = el("div", "logo");
    wrap.setAttribute("aria-hidden", "true");
    var host = hostOf(tool.url);
    function mono() {
      wrap.className = "logo mono";
      wrap.textContent = tool.name.charAt(0).toUpperCase();
    }
    if (!host) { mono(); return wrap; }
    var img = new Image();
    img.alt = "";
    img.width = 30;
    img.height = 30;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", function () { wrap.textContent = ""; mono(); });
    img.addEventListener("load", function () {
      if (img.naturalWidth && img.naturalWidth < 16) { wrap.textContent = ""; mono(); }
    });
    img.src = "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(host) + "&sz=128";
    wrap.appendChild(img);
    return wrap;
  }

  function makeCard(tool, index) {
    var card = el("article", "card");
    card.style.animationDelay = Math.min(index || 0, 12) * 35 + "ms";

    var top = el("div", "card-top");
    top.appendChild(makeLogo(tool));

    var title = el("div", "card-title");
    title.appendChild(el("h3", "", tool.name));
    var cat = catById[tool.category];
    title.appendChild(el("div", "card-cat", cat ? cat.name : ""));
    top.appendChild(title);

    var badges = el("div", "badges");
    badges.appendChild(el("span", "badge badge-" + tool.pricing, tool.pricing));
    top.appendChild(badges);
    card.appendChild(top);

    card.appendChild(el("p", "card-desc", tool.description));

    var tags = el("div", "tags");
    if (tool.trending) tags.appendChild(el("span", "tag", "Trending"));
    if (tool.featured) tags.appendChild(el("span", "tag tag-featured", "Featured"));
    if (tags.childNodes.length) card.appendChild(tags);

    var foot = el("div", "card-foot");
    var a = el("a", "btn btn-primary visit");
    a.href = tool.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.setAttribute("aria-label", "Visit " + tool.name + " website (opens in a new tab)");
    a.appendChild(document.createTextNode("Visit Website "));
    a.insertAdjacentHTML("beforeend", ARROW_SVG);
    foot.appendChild(a);
    card.appendChild(foot);
    return card;
  }

  // append = true adds only the cards that are not on screen yet (no flicker or scroll jump on "Load more")
  function fill(container, list, append) {
    var start = append ? container.children.length : 0;
    if (!append) container.textContent = "";
    var frag = document.createDocumentFragment();
    list.slice(start).forEach(function (t, i) { frag.appendChild(makeCard(t, i)); });
    container.appendChild(frag);
  }

  /* ---------- sorting ---------- */
  function byPopular(a, b) {
    return (a.rank - b.rank) || a.name.localeCompare(b.name);
  }
  function byAZ(a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); }
  function byRecent(a, b) {
    if (a.added !== b.added) return a.added < b.added ? 1 : -1;
    return b.order - a.order;
  }

  /* ---------- filtering ---------- */
  function norm(s) { return String(s || "").toLowerCase(); }

  function matches(t, tokens) {
    var hay = t._hay;
    for (var i = 0; i < tokens.length; i++) {
      if (hay.indexOf(tokens[i]) === -1) return false;
    }
    return true;
  }

  function relevance(t, q) {
    var n = norm(t.name);
    if (n === q) return 4;
    if (n.indexOf(q) === 0) return 3;
    if (n.indexOf(q) !== -1) return 2;
    return 1;
  }

  function getFiltered() {
    var q = norm(state.q).trim();
    var tokens = q ? q.split(/\s+/) : [];
    var list = tools.filter(function (t) {
      if (state.cat !== "all" && t.category !== state.cat) return false;
      if (state.price !== "all" && t.pricing !== state.price) return false;
      if (state.flag === "trending" && !t.trending) return false;
      if (state.flag === "featured" && !t.featured) return false;
      if (tokens.length && !matches(t, tokens)) return false;
      return true;
    });

    if (state.sort === "az") list.sort(byAZ);
    else if (state.sort === "recent") list.sort(byRecent);
    else if (q) {
      list.sort(function (a, b) {
        return (relevance(b, q) - relevance(a, q)) || byPopular(a, b);
      });
    } else list.sort(byPopular);
    return list;
  }

  /* ---------- directory render ---------- */
  var grid, meta, emptyState, loadMoreBtn;

  function renderDirectory(resetLimit) {
    if (resetLimit) state.limit = PAGE_SIZE;
    var list = getFiltered();
    var shown = list.slice(0, state.limit);

    fill(grid, shown, !resetLimit);
    emptyState.hidden = list.length > 0;
    grid.hidden = list.length === 0;
    loadMoreBtn.hidden = list.length <= shown.length;

    var parts = [];
    if (state.flag) parts.push(state.flag === "trending" ? "trending" : "featured");
    if (state.cat !== "all" && catById[state.cat]) parts.push("in " + catById[state.cat].name);
    if (state.price !== "all") parts.push("priced " + state.price);
    if (state.q.trim()) parts.push("matching “" + state.q.trim() + "”");
    var summary = parts.length ? " (" + parts.join(", ") + ")" : "";
    meta.textContent = list.length
      ? "Showing " + shown.length + " of " + list.length + " tool" + (list.length === 1 ? "" : "s") + summary
      : "0 tools found" + summary;
  }

  /* ---------- controls ---------- */
  function syncControls() {
    $("#dirSearch").value = state.q;
    $("#heroSearch").value = state.q;
    $("#catSelect").value = state.cat;
    $("#sortSelect").value = state.sort;
    $$("#pricePills .pill").forEach(function (b) {
      var on = b.getAttribute("data-price") === state.price;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function clearFilters() {
    state.q = ""; state.cat = "all"; state.price = "all"; state.sort = "popular"; state.flag = "";
    syncControls();
    renderDirectory(true);
  }

  function goDirectory(opts) {
    opts = opts || {};
    if (opts.cat !== undefined) state.cat = opts.cat;
    if (opts.q !== undefined) state.q = opts.q;
    if (opts.flag !== undefined) state.flag = opts.flag;
    if (opts.sort !== undefined) state.sort = opts.sort;
    if (opts.price !== undefined) state.price = opts.price;
    syncControls();
    renderDirectory(true);
    scrollToEl($("#directory"));
  }

  function bindControls() {
    var onType = debounce(function (value, source) {
      state.q = value;
      if (source !== "dir") $("#dirSearch").value = value;
      if (source !== "hero") $("#heroSearch").value = value;
      renderDirectory(true);
    }, 140);

    $("#dirSearch").addEventListener("input", function (e) { onType(e.target.value, "dir"); });
    $("#heroSearch").addEventListener("input", function (e) { onType(e.target.value, "hero"); });

    $("#heroSearchForm").addEventListener("submit", function (e) {
      e.preventDefault();
      goDirectory({ q: $("#heroSearch").value });
    });

    $("#catSelect").addEventListener("change", function (e) { state.cat = e.target.value; renderDirectory(true); });
    $("#sortSelect").addEventListener("change", function (e) { state.sort = e.target.value; renderDirectory(true); });

    $$("#pricePills .pill").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.price = btn.getAttribute("data-price");
        syncControls();
        renderDirectory(true);
      });
    });

    $("#clearFilters").addEventListener("click", clearFilters);
    $("#emptyClear").addEventListener("click", clearFilters);
    loadMoreBtn.addEventListener("click", function () { state.limit += PAGE_SIZE; renderDirectory(false); });

    $$("[data-quick]").forEach(function (b) {
      b.addEventListener("click", function () { goDirectory({ q: b.getAttribute("data-quick"), cat: "all", flag: "" }); });
    });

    var t = $("[data-show-trending]");
    var f = $("[data-show-featured]");
    var r = $("[data-show-recent]");
    if (t) t.addEventListener("click", function (e) { e.preventDefault(); goDirectory({ flag: "trending", cat: "all", q: "", sort: "popular" }); });
    if (f) f.addEventListener("click", function (e) { e.preventDefault(); goDirectory({ flag: "featured", cat: "all", q: "", sort: "popular" }); });
    if (r) r.addEventListener("click", function (e) { e.preventDefault(); goDirectory({ flag: "", cat: "all", q: "", sort: "recent" }); });
  }

  /* ---------- mobile menu ---------- */
  function bindNav() {
    var toggle = $("#navToggle");
    var nav = $("#primaryNav");
    function setOpen(open) {
      nav.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    }
    toggle.addEventListener("click", function () { setOpen(!nav.classList.contains("open")); });
    $$("a", nav).forEach(function (a) { a.addEventListener("click", function () { setOpen(false); }); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) { setOpen(false); toggle.focus(); }
    });
    window.addEventListener("resize", function () { if (window.innerWidth > 860) setOpen(false); });
  }

  /* ---------- reveal animation ---------- */
  function bindReveal() {
    var items = $$(".reveal");
    if (!("IntersectionObserver" in window)) {
      items.forEach(function (n) { n.classList.add("in"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    items.forEach(function (n) { io.observe(n); });
  }

  /* ---------- newsletter ---------- */
  function setupNewsletter() {
    var section = $("#newsletter");
    var link = $("[data-newsletter-link]");
    if (!NEWSLETTER_ENDPOINT) {
      if (section) section.hidden = true;
      if (link) link.hidden = true;
      return;
    }
    section.hidden = false;
    var form = $("#newsletterForm");
    var msg = $("#nlMsg");
    var input = $("#nlEmail");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      msg.className = "form-msg";
      var email = input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        msg.classList.add("err");
        msg.textContent = "Please enter a valid email address.";
        input.focus();
        return;
      }
      msg.textContent = "Subscribing…";
      fetch(NEWSLETTER_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ email: email })
      }).then(function (res) {
        if (!res.ok) throw new Error("bad status");
        msg.classList.add("ok");
        msg.textContent = "Thanks for subscribing!";
        form.reset();
      }).catch(function () {
        msg.classList.add("err");
        msg.textContent = "Something went wrong. Please try again later.";
      });
    });
  }

  /* ---------- home sections ---------- */
  function renderHome() {
    var trending = tools.filter(function (t) { return t.trending; }).sort(byPopular).slice(0, HOME_ROW);
    var featured = tools.filter(function (t) { return t.featured; }).sort(byPopular).slice(0, HOME_ROW);
    var recent = tools.slice().sort(byRecent).slice(0, HOME_ROW);
    fill($("#trendingGrid"), trending);
    fill($("#featuredGrid"), featured);
    fill($("#recentGrid"), recent);

    // categories
    var counts = {};
    tools.forEach(function (t) { counts[t.category] = (counts[t.category] || 0) + 1; });
    var catGrid = $("#categoryGrid");
    catGrid.textContent = "";
    categories.forEach(function (c) {
      var b = el("button", "cat");
      b.type = "button";
      b.setAttribute("aria-label", c.name + ", " + (counts[c.id] || 0) + " tools");
      var icon = el("span", "cat-icon", c.icon);
      icon.setAttribute("aria-hidden", "true");
      b.appendChild(icon);
      b.appendChild(el("span", "cat-name", c.name));
      b.appendChild(el("span", "cat-count", (counts[c.id] || 0) + " tool" + (counts[c.id] === 1 ? "" : "s")));
      b.addEventListener("click", function () { goDirectory({ cat: c.id, q: "", flag: "" }); });
      catGrid.appendChild(b);
    });

    // footer categories (largest six)
    var footer = $("#footerCats");
    footer.textContent = "";
    categories.slice().sort(function (a, b) { return (counts[b.id] || 0) - (counts[a.id] || 0); }).slice(0, 6).forEach(function (c) {
      var li = el("li");
      var a = el("a", "", c.name);
      a.href = "#directory";
      a.addEventListener("click", function (e) { e.preventDefault(); goDirectory({ cat: c.id, q: "", flag: "" }); });
      li.appendChild(a);
      footer.appendChild(li);
    });

    // category select
    var sel = $("#catSelect");
    categories.forEach(function (c) {
      var o = el("option", "", c.name + " (" + (counts[c.id] || 0) + ")");
      o.value = c.id;
      sel.appendChild(o);
    });

    // stats
    var free = tools.filter(function (t) { return t.pricing === "Free" || t.pricing === "Freemium"; }).length;
    countUp($("#statTools"), tools.length);
    countUp($("#statCats"), categories.length);
    countUp($("#statFree"), free);
    $("#heroCount").textContent = tools.length.toLocaleString("en-US");
  }

  /* ---------- init ---------- */
  function init(data) {
    categories = data.categories || [];
    tools = (data.tools || []).slice();
    categories.forEach(function (c) { catById[c.id] = c; });
    tools.forEach(function (t) {
      t._hay = norm(t.name + " " + t.description + " " + (catById[t.category] ? catById[t.category].name : ""));
    });

    grid = $("#toolGrid");
    meta = $("#resultsMeta");
    emptyState = $("#emptyState");
    loadMoreBtn = $("#loadMore");

    renderHome();

    var params = new URLSearchParams(window.location.search);
    var q = params.get("q");
    var cat = params.get("cat");
    if (q) state.q = q;
    if (cat && catById[cat]) state.cat = cat;

    bindControls();
    syncControls();
    renderDirectory(true);
    if (q || (cat && catById[cat])) setTimeout(function () { scrollToEl($("#directory")); }, 250);
  }

  function showError() {
    $("#loadError").hidden = false;
    meta = $("#resultsMeta");
    if (meta) meta.textContent = "The tool catalog could not be loaded.";
  }

  function loadData(i) {
    return fetch(DATA_URLS[i], { headers: { "Accept": "application/json" } })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .catch(function (err) {
        if (i + 1 < DATA_URLS.length) return loadData(i + 1);
        throw err;
      });
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("#year").textContent = new Date().getFullYear();
    bindNav();
    bindReveal();
    setupNewsletter();

    loadData(0).then(init).catch(showError);
  });
})();

/* Motion layer: pointer glow, background parallax and card spotlight.
   Time-based damping keeps the feel identical at 60, 120 or 240 Hz; the loop sleeps when nothing moves. */
(function () {
  "use strict";
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var glow = document.createElement("div");
  glow.className = "cursor-glow";
  glow.setAttribute("aria-hidden", "true");
  document.body.appendChild(glow);
  var bg = document.querySelector(".bg-glow");

  var W = window.innerWidth, H = window.innerHeight;
  var tx = W / 2, ty = H / 3, x = tx, y = ty, last = 0, raf = 0;

  function frame(now) {
    var dt = Math.min(64, now - (last || now));
    last = now;
    var k = 1 - Math.exp(-dt / 110);
    x += (tx - x) * k;
    y += (ty - y) * k;
    glow.style.transform = "translate3d(" + x + "px," + y + "px,0) translate(-50%,-50%)";
    if (bg) bg.style.transform = "translate3d(" + ((0.5 - x / W) * W * 0.012) + "px," + ((0.5 - y / H) * W * 0.012) + "px,0)";
    if (Math.abs(tx - x) + Math.abs(ty - y) > 0.05) raf = requestAnimationFrame(frame);
    else { raf = 0; last = 0; }
  }
  function wake() { if (!raf) raf = requestAnimationFrame(frame); }

  var spotEl = null, sx = 0, sy = 0, pending = false;
  function paint() {
    pending = false;
    if (!spotEl) return;
    spotEl.style.setProperty("--mx", sx + "px");
    spotEl.style.setProperty("--my", sy + "px");
  }

  document.addEventListener("pointermove", function (e) {
    tx = e.clientX; ty = e.clientY;
    glow.classList.add("on");
    wake();
    var t = e.target.closest ? e.target.closest(".card, .cat") : null;
    if (!t) return;
    var r = t.getBoundingClientRect();
    spotEl = t; sx = e.clientX - r.left; sy = e.clientY - r.top;
    if (!pending) { pending = true; requestAnimationFrame(paint); }
  }, { passive: true });
  document.documentElement.addEventListener("mouseleave", function () { glow.classList.remove("on"); });
  window.addEventListener("resize", function () { W = window.innerWidth; H = window.innerHeight; }, { passive: true });
})();
