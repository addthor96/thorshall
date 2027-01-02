import dashboard from "../functions/admin-dashboard.js";
import route from "../lib/owner-route.js";
import stats from "../lib/stats-auth.js";

const renewScript = seconds => `<script defer data-grant-seconds="${seconds}" src="/assets/owner-renew.js?v=1"></script>`;
// A stale grant gets no private markup. Restore via a same-origin POST, just
// like a visible dashboard, then reload through the normal authorization gate.
function resumePage() {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="dark"><title>Thor’s Hall</title>
    <link rel="stylesheet" href="/assets/admin.css?v=20261226-owner-history">
    ${renewScript(0)}</head><body data-owner-resume><main class="shell admin-shell">
    <p id="owner-resume-status" role="status">Checking your sign-in…</p>
    <button id="owner-resume-retry" type="button" hidden>Try again</button>
    <a href="/">Return home</a></main></body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store",
      "Netlify-CDN-Cache-Control": "no-store", "Vary": "Cookie", "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}

export const config = { path: "/r/:key", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip","domain"] } };
export default async function workspace(request, context) {
  const url = new URL(request.url);
  const event = { rawUrl: request.url, path:url.pathname, httpMethod: request.method,
    queryStringParameters: Object.fromEntries(url.searchParams), headers:Object.fromEntries(request.headers) };
  if (context?.deploy?.context !== "production" || context.deploy.published !== true || !route.matchesOwnerPage(event)) {
    return new Response("Not found.", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  const result = await dashboard.handler(event);
  if (result.statusCode === 404 && request.method === "GET" && stats.canResumeAdmin(event)) return resumePage();
  const seconds = stats.renewableGrantSeconds(event);
  const html = result.statusCode === 200 && seconds > 0
    ? result.body.replace("<head>", "<head>" + renewScript(seconds)) : result.body;
  return new Response(html, {status:result.statusCode, headers:result.headers});
}
