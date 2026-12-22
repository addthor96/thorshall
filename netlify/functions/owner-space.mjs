import dashboard from "../functions/admin-dashboard.js";
import route from "../lib/owner-route.js";

export const config = { path: "/r/:key", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip","domain"] } };
export default async function workspace(request, context) {
  const url = new URL(request.url);
  const event = { rawUrl: request.url, path:url.pathname, httpMethod: request.method,
    queryStringParameters: Object.fromEntries(url.searchParams), headers:Object.fromEntries(request.headers) };
  if (context?.deploy?.context !== "production" || context.deploy.published !== true || !route.matchesOwnerPage(event)) {
    return new Response("Not found.", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  const result = await dashboard.handler(event);
  return new Response(result.body, {status:result.statusCode, headers:result.headers});
}
