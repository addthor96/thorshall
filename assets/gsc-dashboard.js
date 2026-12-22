(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const fmt = new Intl.NumberFormat("en-US");
  const small = new Intl.NumberFormat("en-US", {notation:"compact", maximumFractionDigits:1});
  const number = n => n == null ? "—" : fmt.format(n);
  const percent = n => n == null ? "—" : (100 * n).toFixed(2) + "%";
  const rank = n => n > 0 ? n.toFixed(2) : "—";
  const date = (v, year = false) => !v ? "—" : new Date(v).toLocaleDateString("en-GB", {
    day:"numeric", month:"short", year:year ? "numeric" : undefined, timeZone:"UTC"
  });
  const time = v => date(v) + ", " + new Date(v).toISOString().slice(11,16) + " UTC";
  const path = text => String(text || "").replace(/^https:\/\/thorshall\.gg\//, "/");
  function element(tag, value, cls) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (cls) node.className = cls;
    return node;
  }

  async function request(endpoint) {
    const response = await fetch("/.netlify/functions/" + endpoint, {
      credentials:"same-origin", cache:"no-store", redirect:"error"
    });
    if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("Google data is unavailable. Try again shortly.");
    const result = await response.json();
    if (response.status === 401 && result.error === "Unauthorized") {
      location.replace("/gsc-dashboard");
      throw new Error("Sign in again to view this report.");
    }
    if (!response.ok || !result.ok) throw new Error(result.error || "Could not load this report.");
    return result;
  }

  function metric(data, key, format) {
    const now = data.totals[key], previous = data.previousTotals[key];
    const value = byId(key), delta = byId(key + "Delta");
    value.textContent = format(now);
    value.title = value.textContent;
    if (now >= 1000000) value.textContent = small.format(now);
    delta.replaceChildren();
    const diff = data.change[key];
    const isPosition = key === "position";
    if ((isPosition && (!now || !previous)) || (key === "ctr" && (!data.totals.impressions || !data.previousTotals.impressions))) {
      delta.textContent = "No comparison";
      return;
    }
    if (diff === null) delta.append(element("b", "New", "good"));
    else if (diff !== 0) {
      const up = isPosition ? diff < 0 : diff > 0;
      const amount = isPosition ? Math.abs(diff).toFixed(2) : (100 * Math.abs(diff)).toFixed(1) + "%";
      delta.append(element("b", (up ? "↑ " : "↓ ") + amount, up ? "good" : "bad"));
    } else delta.append(element("b", "No change"));
    delta.append("vs " + format(previous));
    delta.title = "Previous 28 days · " + date(data.period.previous.startDate) + " – " + date(data.period.previous.endDate, true);
  }

  function rankings(id, rows, field) {
    const body = byId(id);
    body.replaceChildren();
    if (!rows.length) {
      const empty = element("td", id === "pages" ? "No pages reported." : "No queries reported.", "placeholder");
      empty.colSpan = 5;
      const tr = element("tr");
      tr.append(empty);
      body.append(tr);
    }
    for (const row of rows.slice(0, 30)) {
      const tr = element("tr");
      tr.append(element("td", field === "page" ? path(row.page) : row.query));
      for (const [label, value] of [["Clicks", number(row.clicks)], ["Impr.", number(row.impressions)], ["CTR", percent(row.ctr)], ["Position", rank(row.position)]]) {
        const td = element("td", value);
        td.dataset.label = label;
        tr.append(td);
      }
      body.append(tr);
    }
  }

  function sitemaps(items) {
    const list = byId("sitemaps");
    list.replaceChildren();
    byId("sitemapSummary").textContent = items.length + " detected";
    if (!items.length) list.append(element("p","No sitemap returned.","placeholder"));
    for (const s of items) {
      const item = element("div", null, "map");
      const title = element("strong", path(s.path));
      title.title = s.path;
      const dl = element("dl");
      function row(name, value, cls) {
        const entry = element("div");
        entry.append(element("dt", name), element("dd", value, cls));
        dl.append(entry);
      }
      const web = s.contents?.find(c => c.type === "web") || s.contents?.[0];
      row("URLs submitted", number(web?.submitted));
      row("Last submitted", date(s.lastSubmitted, true));
      row("Last read", s.isPending ? "Pending" : date(s.lastDownloaded, true));
      row("Warnings", number(s.warnings), s.warnings ? "bad" : "good");
      row("Errors", number(s.errors), s.errors ? "bad" : "good");
      item.append(title, dl);
      list.append(item);
    }
  }

  const chart = byId("chart");
  let days = [], selected = -1;
  const inset = 35;
  function draw() {
    const bounds = chart.getBoundingClientRect();
    if (!days.length || bounds.width <= inset * 2) return;
    const ratio = Math.min(devicePixelRatio || 1, 3);
    const w = bounds.width, h = bounds.height;
    chart.width = Math.round(w * ratio);
    chart.height = Math.round(h * ratio);
    const ctx = chart.getContext("2d");
    ctx.scale(ratio, ratio);
    const base = h - 30, top = 13;
    const x = i => days.length < 2 ? w/2 : inset + i * (w - 2 * inset) / (days.length - 1);
    const y = (value, max) => base - (base - top) * value / max;
    function line(x1,y1,x2,y2,color) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.font = '12px "Segoe UI", sans-serif';
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = "#b1bdcf";
    const labels = Math.min(days.length, Math.max(2, Math.floor(w / 90)));
    for (let j = 0; j < labels; j++) {
      const i = Math.round(j * (days.length - 1) / Math.max(labels - 1, 1));
      ctx.fillText(date(days[i].date), x(i), h - 11);
    }
    for (let i = 0; i <= 4; i++) line(inset, y(i,4), w-inset, y(i,4), "#ffffff20");
    if (selected >= 0) line(x(selected),top,x(selected),base,"#ffffff66");
    function series(key, color, left) {
      const max = Math.max(4, Math.ceil(Math.max(...days.map(r => r[key])) / 4) * 4);
      ctx.textAlign = left ? "left" : "right";
      ctx.fillStyle = color;
      for (let i = 0; i <= 4; i++) ctx.fillText(small.format(max*i/4), left ? 0 : w, y(i,4), inset-4);
      ctx.beginPath();
      ctx.lineJoin = "round";
      days.forEach((d,i) => ctx.lineTo(x(i),y(d[key],max)));
      ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.stroke();
      const index = selected < 0 ? days.length-1 : selected;
      ctx.beginPath(); ctx.arc(x(index),y(days[index][key],max),3.7,0,2*Math.PI); ctx.fill();
    }
    series("impressions", "#97c4fc", false);
    series("clicks", "#f2cb8a", true);
    const day = days[selected < 0 ? days.length-1 : selected];
    byId("chart-detail").textContent = date(day.date) + " · " + number(day.clicks) + (day.clicks === 1 ? " click" : " clicks") +
      " · " + number(day.impressions) + (day.impressions === 1 ? " impression" : " impressions");
  }
  function select(index) {
    if (!days.length || index === selected) return;
    selected = index; draw();
  }
  function point(e) {
    const rect = chart.getBoundingClientRect();
    const p = (e.clientX - rect.left - inset) / (rect.width - 2 * inset);
    select(Math.round(Math.min(1, Math.max(0,p)) * (days.length - 1)));
  }
  chart.addEventListener("pointerdown", point);
  chart.addEventListener("pointermove", point);
  chart.addEventListener("pointerleave", e => {if (e.pointerType === "mouse") select(-1);});
  chart.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = selected < 0 ? days.length-1 : selected;
    select(Math.max(0, Math.min(days.length-1, i + (e.key === "ArrowLeft" ? -1 : 1))));
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(draw).observe(chart);
  else window.addEventListener("resize", draw);

  async function inspect() {
    const button = byId("inspect-again");
    if (button.disabled) return;
    button.disabled = true;
    const summary = byId("inspect-summary"), coverage = byId("coverage");
    coverage.replaceChildren();
    summary.textContent = "Inspecting up to 100 URLs from the current sitemap…";
    try {
      const result = await request("gsc-index-status");
      const rows = result.results;
      const pass = rows.filter(r => r.verdict === "PASS").length;
      summary.textContent = rows.length ? pass + " of " + rows.length + " checked URLs passed inspection · " + time(result.generatedAt) : "No sitemap URLs found.";
      if (!rows.length) return;
      const table = element("table");
      const heading = table.createTHead().insertRow();
      for (const name of ["Page","Google coverage","Last crawl"]) heading.append(element("th", name));
      const body = table.createTBody();
      for (const row of rows) {
        const tr = body.insertRow();
        const state = element("td", row.error || row.coverageState || row.verdict || "Unknown", row.verdict === "PASS" ? "good" : "bad");
        const crawl = element("td", date(row.lastCrawlTime, true));
        state.dataset.label = "Google coverage";
        crawl.dataset.label = "Last crawl";
        tr.append(element("td", path(row.url)), state, crawl);
      }
      coverage.append(table);
    } catch (err) {
      summary.textContent = "Inspection failed. " + err.message;
    } finally { button.disabled = false; }
  }

  async function load() {
    const button = byId("refresh"), error = byId("error");
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    error.hidden = true;
    const status = byId("generated"), previous = status.textContent;
    status.textContent = days.length ? "Refreshing…" : "Loading report…";
    try {
      const data = await request("gsc-report");
      const property = byId("property");
      property.textContent = data.property.siteUrl.replace(/^sc-domain:/, "");
      property.title = data.property.permissionLevel;
      status.textContent = "Updated " + time(data.generatedAt);
      const period = data.period.current;
      const provisional = data.period.firstIncompleteDate;
      byId("period").textContent = date(period.startDate) + " – " + date(period.endDate, true) +
        (provisional ? " · Preliminary data from " + date(provisional, true) : "");
      metric(data,"clicks",number); metric(data,"impressions",number);
      metric(data,"ctr",percent); metric(data,"position",rank);
      sitemaps(data.sitemaps || []);
      rankings("pages",data.topPages || [],"page");
      rankings("queries",data.topQueries || [],"query");
      days = data.daily || [];
      selected = -1;
      byId("chart-empty").hidden = days.length > 0;
      byId("chart-empty").textContent = "No daily figures returned.";
      chart.hidden = !days.length;
      draw();
    } catch (err) {
      status.textContent = days.length ? previous : "Report unavailable";
      error.textContent = (days.length ? "Refresh failed. Showing the last report. " : "") + err.message;
      error.hidden = false;
      if (!days.length) {
        for (const empty of document.querySelectorAll(".gsc .placeholder")) empty.textContent = "Unavailable";
      }
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
  byId("inspect").addEventListener("click", () => {
    const panel = byId("inspection");
    panel.hidden = !panel.hidden;
    byId("inspect").setAttribute("aria-expanded",String(!panel.hidden));
    if (!panel.hidden && !byId("inspect-summary").textContent) inspect();
  });
  byId("inspect-again").addEventListener("click", inspect);
  byId("refresh").addEventListener("click", load);
  load();
})();
