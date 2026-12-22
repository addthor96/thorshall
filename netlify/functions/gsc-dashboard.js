const auth = require("../lib/stats-auth");
const gsc = require("../lib/gsc-auth");

function headers(extra = {}) {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, private",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    ...extra
  };
}

const { header } = require("../lib/render-hall.cjs");

function pageStart(title) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="theme-color" content="#0e1219">
<title>${title} | Thor’s Hall</title>
<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png">
<link rel="stylesheet" href="/assets/gsc-dashboard.css?v=20261222-stable">
<link rel="stylesheet" href="/assets/hall-nav.css?v=20261222-hall2">
<link rel="stylesheet" href="/assets/hall-profile.css?v=20261222-pair">
<script defer src="/assets/hall-nav.js?v=20261222-hall2"></script>
<script defer src="/assets/hall-profile.js?v=20261222-hall2"></script>
</head>
<body data-hall-page="gsc-dashboard">
${header("gsc-dashboard")}`;
}

function loginPage(message = "") {
  return `${pageStart("Sign in to Search Console")}
<main class="gsc-login">
  <section class="gsc-panel">
    <h1>Search Console</h1>
    <p>Sign in to view private search reports.</p>
    ${message ? '<p class="gsc-error" role="alert">' + escapeHtml(message) + '</p>' : ''}
    <form method="post" action="/.netlify/functions/gsc-dashboard">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
      <button class="gsc-btn primary" type="submit">Open dashboard</button>
    </form>
  </section>
</main>
</body>
</html>`;
}

function rankingTable(id, label, key) {
  return `<section class="gsc-panel rankings">
    <h2>${label}</h2>
    <table aria-label="${label}">
      <thead><tr><th scope="col">${key}</th><th scope="col">Clicks</th><th scope="col">Impr.</th><th scope="col">CTR</th><th scope="col">Position</th></tr></thead>
      <tbody id="${id}"><tr><td class="placeholder" colspan="5">Loading…</td></tr></tbody>
    </table>
  </section>`;
}

function dashboardPage(owner) {
  return `${pageStart("Search Console")}
<main class="gsc">
  <div class="gsc-heading">
    <div>
      <h1>Search Console</h1>
      <div class="meta"><strong id="property">thorshall.gg</strong><span id="generated" role="status">Loading report…</span></div>
    </div>
    <div class="actions">
      <button class="gsc-btn primary" id="refresh" type="button">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 11a9 9 0 0 1 15-6l3 3M21 3v5h-5M21 13a9 9 0 0 1-15 6l-3-3M3 21v-5h5"/></svg>
        Refresh
      </button>
      <button class="gsc-btn" type="button" id="inspect" aria-controls="inspection" aria-expanded="false">
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10l2 2 4-4"/></svg>
        Index status
      </button>
      <a class="gsc-btn exit" href="/.netlify/functions/gsc-dashboard?logout=1" aria-label="Sign out of ${owner ? 'admin' : 'Search Console'}">Sign out</a>
    </div>
  </div>
  <p class="gsc-error" id="error" role="alert" hidden></p>
  <section class="gsc-panel" id="inspection" aria-labelledby="inspect-heading" hidden>
    <div class="panel-head"><h2 id="inspect-heading">Index status</h2><button class="gsc-btn" id="inspect-again" type="button">Check again</button></div>
    <p id="inspect-summary" role="status"></p>
    <div id="coverage"></div>
    <a href="/.netlify/functions/gsc-index-status">View raw inspection data</a>
  </section>
  <section class="gsc-panel metrics" aria-label="28-day totals compared to the previous 28 days">
    ${[["clicks","Clicks"],["impressions","Impressions"],["ctr","Average CTR"],["position","Avg. position"]].map(([id, label]) => `
      <div class="metric">
        <span>${label}</span><strong id="${id}">—</strong>
        <div class="delta" id="${id}Delta"></div>
      </div>`).join("")}
  </section>
  <div class="report-grid">
    <section class="gsc-panel performance">
      <div class="panel-head"><h2>28-day performance</h2><span id="period"></span></div>
      <div class="legend"><span>Clicks</span><span>Impressions</span></div>
      <div class="chart-frame">
        <canvas id="chart" tabindex="0" role="img" aria-label="Daily clicks and impressions. Use the arrow keys to explore dates." aria-describedby="chart-detail"></canvas>
        <p class="placeholder" id="chart-empty">Loading chart…</p>
      </div>
      <output id="chart-detail" for="chart"></output>
    </section>
    <section class="gsc-panel sitemaps">
      <div class="panel-head"><h2>Sitemap status</h2><span id="sitemapSummary"></span></div>
      <div id="sitemaps"><p class="placeholder">Loading…</p></div>
    </section>
  </div>
  <div class="table-grid">
    ${rankingTable("pages","Top pages","Page")}
    ${rankingTable("queries","Top queries","Query")}
  </div>
  <noscript><p class="gsc-error">Enable JavaScript to load the report.</p></noscript>
</main>
<script defer src="/assets/gsc-dashboard.js?v=20261222-review"></script>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[c]));
}

exports.handler = async function (event) {
  if (event.queryStringParameters?.logout === "1") {
    const owner = auth.isAuthorized(event, "admin");
    return {
      statusCode: 303,
      headers: headers({
        Location: owner ? "/.netlify/functions/stats-session?logout=1" : "/gsc-dashboard",
        "Set-Cookie": auth.expiredCookie(auth.GSC_COOKIE)
      }),
      body: ""
    };
  }
  if (!gsc.configured()) {
    return { statusCode: 503, headers: headers(), body: loginPage("Dashboard security variables are not configured.") };
  }
  if (event.httpMethod === "POST") {
    const host = event.headers?.host || event.headers?.Host;
    const origin = event.headers?.origin || event.headers?.Origin;
    if (!host || origin !== `https://${host}`) {
      return { statusCode: 403, headers: headers(), body: loginPage("Please sign in from this website.") };
    }
    const body = event.body || "";
    if (body.length > 8192) return { statusCode: 413, headers: headers(), body: "Request too large." };
    const params = new URLSearchParams(event.isBase64Encoded ? Buffer.from(body, "base64").toString("utf8") : body);
    const cookie = gsc.loginCookie(params.get("password"));
    if (!cookie) return { statusCode: 401, headers: headers(), body: loginPage("Incorrect password.") };
    return {
      statusCode: 303,
      headers: headers({ Location: "/gsc-dashboard", "Set-Cookie": cookie }),
      body: ""
    };
  }
  return { statusCode: 200, headers: headers(), body: gsc.authorized(event) ? dashboardPage(auth.isAuthorized(event, "admin")) : loginPage() };
};

exports.config = {
  path: "/.netlify/functions/gsc-dashboard",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
