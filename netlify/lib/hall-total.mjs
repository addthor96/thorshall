import giveaway from "./giveaway-store.js";

function reply(method, status, totalMinor) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": status === 200 ? "public, max-age=0, must-revalidate" : "no-store",
    "Netlify-CDN-Cache-Control": status === 200 ? "public, max-age=15" : "no-store"
  };
  if (status === 405) headers.Allow = "GET, HEAD";
  const payload = status === 200
    ? { available: true, currency: "USD", totalMinor }
    : { available: false };
  return new Response(method === "HEAD" ? null : JSON.stringify(payload), { status, headers });
}

// The admin tracker validates the ledger and recomputes the total from non-void
// entries. Reuse that validation and store isolation, exposing only the sum.
export function createHallTotal(getStore) {
  return async function hallTotal(request, context) {
    const { method, url } = request;
    if (method !== "GET" && method !== "HEAD") return reply(method, 405);
    if (new URL(url).search) return reply(method, 400);
    try {
      const store = giveaway.openStore(getStore, {
        rawUrl: url,
        headers: { host: request.headers.get("host") },
        deployContext: context?.deploy?.context,
        published: context?.deploy?.published
      });
      const { ledger, etag } = await giveaway.readLedger(store);
      // readLedger returns a provisional empty ledger for a missing blob.
      if (!etag) return reply(method, 503);
      return reply(method, 200, ledger.totalMinor);
    } catch {
      return reply(method, 503);
    }
  };
}
