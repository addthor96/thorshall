// A public indicator for a single channel. Never send a viewer's session to Twitch.
const CHANNEL = "4ddthor";
const STREAMS_URL = "https://api.twitch.tv/helix/streams?user_login=" + CHANNEL + "&first=1";
const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const UNKNOWN = { status: "unknown", checkedAt: null };

function reply(request, data, ttl = 0, status = 200) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": ttl ? "public, max-age=0, must-revalidate" : "no-store",
    "Netlify-CDN-Cache-Control": ttl ? "public, durable, max-age=" + ttl : "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow"
  };
  if (status === 405) headers.Allow = "GET, HEAD";
  return new Response(request.method === "HEAD" ? null : JSON.stringify(data), { status, headers });
}

// Warm invocations share the app token and a single in-flight status request.
// The durable CDN cache shares the public result across regions and cold starts.
export function createLiveHandler({ env = process.env, fetcher = fetch, now = Date.now } = {}) {
  let token, cached, pending;

  async function refresh() {
    const clientId = env.TWITCH_CLIENT_ID;
    const clientSecret = env.TWITCH_CLIENT_SECRET;
    const signal = AbortSignal.timeout(5500);
    let retryMs = 20_000;
    async function call(url, options) {
      const response = await fetcher(url, { ...options, redirect: "error", signal });
      if (response.status === 429) {
        const reset = Number(response.headers.get("Ratelimit-Reset")) * 1000 - now();
        retryMs = Math.min(600_000, Math.max(60_000, reset || 0));
      }
      return response;
    }

    try {
      if (!clientId?.trim() || !clientSecret?.trim()) throw new Error("Not configured");
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!token || token.expiresAt <= now()) {
          const auth = await call(TOKEN_URL, {
            method: "POST",
            body: new URLSearchParams({
              client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials"
            })
          });
          if (auth.status !== 200) break;
          const grant = await auth.json();
          if (typeof grant.access_token !== "string" || !grant.access_token.trim() ||
              !Number.isFinite(grant.expires_in) || grant.expires_in <= 0) break;
          token = { value: grant.access_token, expiresAt: now() + grant.expires_in * 1000 - 60_000 };
        }

        const result = await call(STREAMS_URL, {
          headers: { "Client-Id": clientId, Authorization: "Bearer " + token.value }
        });
        if (result.status === 401) {
          token = null;
          continue;
        }
        if (result.status !== 200) break;
        const { data } = await result.json();
        // Only Twitch's successful, filtered, empty stream list means offline.
        if (!Array.isArray(data) || data.length > 1) break;
        if (data.length && (data[0]?.user_login !== CHANNEL || data[0].type !== "live")) break;
        const checked = now();
        return {
          data: { status: data.length ? "live" : "offline", checkedAt: new Date(checked).toISOString() },
          until: checked + 30_000
        };
      }
    } catch {
      // Never forward upstream error text, credentials, or a previous stream state.
    }
    return { data: UNKNOWN, until: now() + retryMs };
  }

  return async function hallLive(request) {
    if (request.method !== "GET" && request.method !== "HEAD") return reply(request, UNKNOWN, 0, 405);
    if (new URL(request.url).search) return reply(request, UNKNOWN, 0, 400);
    if (!cached || cached.until <= now()) {
      pending ??= refresh().finally(() => { pending = null; });
      cached = await pending;
    }
    // Do not let a cache hit start a fresh 30-second window.
    const ttl = Math.max(0, Math.floor((cached.until - now()) / 1000));
    return reply(request, cached.data, ttl);
  };
}

export default createLiveHandler();
