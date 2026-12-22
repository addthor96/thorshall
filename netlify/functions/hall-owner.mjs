import twitch from "../lib/hunt-twitch-auth.js";
import stats from "../lib/stats-auth.js";
import route from "../lib/owner-route.js";

const ORIGIN = "https://thorshall.gg";

function reply(status, body, extra = {}) {
  return Response.json(body, { status, headers: { ...twitch.HEADERS, ...extra } });
}

// GET only controls a menu item. Only an explicit, same-origin POST can mint
// a short-lived, session-bound admin cookie. No caller-supplied identities.
export function createOwnerHandler({ connectStore, fetcher } = {}) {
  return async function owner(request, context) {
    const post = request.method === "POST";
    if (!post && request.method !== "GET") return reply(405, { ok: false }, { Allow: "GET, POST" });
    const url = new URL(request.url);
    // Some runtimes supply a zero-length stream for an empty POST. No body
    // fields are consumed, even when Content-Length is unavailable.
    if (url.search || Number(request.headers.get("content-length")) > 0) return reply(400, { ok: false });
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if ((site && site !== "same-origin") || (origin && origin !== ORIGIN) ||
        (post && (origin !== ORIGIN || request.headers.get("x-thorshall-request") !== "open-admin"))) {
      return reply(403, { ok: false });
    }
    const denied = () => post ? reply(403, { ok: false }) : reply(200, { owner: false });
    if (url.origin !== ORIGIN || (request.headers.has("host") && request.headers.get("host").toLowerCase() !== url.host) ||
        context?.deploy?.context !== "production" ||
        context?.deploy?.published !== true) return denied();

    const event = {
      rawUrl: request.url,
      headers: Object.fromEntries(request.headers),
      deployContext: context.deploy.context,
      published: context.deploy.published
    };
    try {
      const passwordAdmin = stats.isAuthorized(event, "admin") && !stats.isTwitchGrant(event);
      const hasTwitchCookie = (request.headers.get("cookie") || "").split(";")
        .some(item => item.trim().startsWith(twitch.SESSION_COOKIE + "="));
      // Never reveal a private route via markup, public GETs or a login redirect.
      // A password-only owner can also return from the public navigation.
      if (!hasTwitchCookie) {
        if (!passwordAdmin) return denied();
        return reply(200, post ? { ok: true, path: route.ownerPath() } : { owner: false, admin: true });
      }
      const ownerId = stats.twitchOwnerId();
      if (!ownerId) return denied();
      const info = await twitch.predictionAuthInfo(event, {
        connectStore, fetcher, revalidateUserId: post ? ownerId : undefined
      });
      const exp = Date.parse(info.authExpiresAt);
      if (!stats.isTwitchOwner(info.viewer) || !Number.isFinite(exp) || exp <= Date.now()) return denied();
      if (!post) return reply(200, passwordAdmin ? { owner: true, admin: true } : { owner: true });
      // Do not overwrite an existing password-based admin session.
      if (passwordAdmin) return reply(200, { ok: true, path: route.ownerPath() });
      const cookie = stats.twitchAdminCookie(event, info.viewer, exp);
      return cookie ? reply(200, { ok: true, path: route.ownerPath() }, { "Set-Cookie": cookie }) : denied();
    } catch {
      return reply(503, { ok: false });
    }
  };
}

export default createOwnerHandler({
  async connectStore(event) {
    const { getStore } = await import("@netlify/blobs");
    return getStore({ name: twitch.storeName(event), consistency: "strong" });
  }
});
