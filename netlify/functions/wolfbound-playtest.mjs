// Temporary read-only game route. Removing this file removes both the page
// and its assets. Never forward site cookies, query strings, or user headers.
import { createHash } from "node:crypto";

export const config = { path: ["/wolfbound", "/wolfbound/", "/wolfbound-v20/*"] };

const origin = "https://wolfbound-playtest-h9v20.addthor1996.chatgpt.site";
const code = {
  "/index.html": "0afe1ba16e04b0db3dadb67b04ded7d2a473988a5604e46f1e33370ae001d3aa",
  "/wolfbound-v20/awards.css": "9ad4ce177e91c41629b43e9d85c8899858d6a43bd4020f7cfc16c69f34b64f01",
  "/wolfbound-v20/awards.js": "39472138430320878595e22f9b90e9a5132a7f2098bf003882921a0d88401792",
  "/wolfbound-v20/controls.css": "2a845b7889d32a2924a88c469be7b30990c277c35c6580aeaff2e57ef8947ed6",
  "/wolfbound-v20/counter.css": "12860586796256c7fa5cd75ab0704f4b801eb0d0078a8a614a1bee4b7dd2cbbf",
  "/wolfbound-v20/engine.js": "45620d7e6b9d0902d07d2ac8c4543f57b1d7a7576bd9ad6e2d42e7f115b9e89c",
  "/wolfbound-v20/game.js": "1cfbee5897c2742c1353b7ab17319b1075c382069f65a5a8df056597353b01b9",
  "/wolfbound-v20/hunt.css": "39842f54e80079dc9c7b18aa9c983fa9df884c77b173bac7e9a3fd4b9c30932c",
  "/wolfbound-v20/moon-audio.js": "5291b1696ca93b40e27d01e50f2108e71c72ac6f0e979d18f67ce3010e999614",
  "/wolfbound-v20/moon-fight.js": "98685d7fbb2633c874a44f478def970bdf98b6314be752fb9c2cbc0274928c16",
  "/wolfbound-v20/style.css": "fcb1c275d7fab9c68e3bb4be2738b27ef9fb4561f9d4b27efd283751a1c207ca",
  "/wolfbound-v20/game-21.js": "7d1faeb2fc84c54eb4a6f06d0ae6823c8624787365f29c3e88615bad5a15eabe",
  "/wolfbound-v20/moon-fight-21.js": "d2f9c194028cea03d52a639cd1c3b8ac451053fae27de9f18c5cda77efd93ab8"
};
const mime = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", txt: "text/plain; charset=utf-8",
  webp: "image/webp", ttf: "font/ttf", mp3: "audio/mpeg"
};
const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
};
function fail(status) {
  return new Response(status === 404 ? "Not found" : "Wolfbound is currently unavailable.", { status, headers });
}
export default async function playtest(request) {
  if (!["GET","HEAD"].includes(request.method)) return fail(405);
  const { pathname } = new URL(request.url);
  const root = pathname === "/wolfbound" || pathname === "/wolfbound/";
  const path = root ? "/index.html" : pathname;
  if (!root && !(path.startsWith("/wolfbound-v20/") && Object.hasOwn(code,path)) &&
      !/^\/wolfbound-v20\/(?:art|moon)\/[a-z0-9_-]+\.(?:webp|ttf|mp3|txt)$/i.test(path)) return fail(404);
  // Use the raw scene so no hosting wrapper can alter the verified document.
  try {
    const response = await fetch(origin + (root ? "/wolfbound-v20/scene-21.txt" : path), {
      redirect: "error", signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) return fail(response.status === 404 ? 404 : 502);
    const type = mime[path.split(".").pop()];
    let body;
    if (Object.hasOwn(code,path)) {
      body = (await response.text()).replace(/\r\n/g, "\n");
      if (createHash("sha256").update(body).digest("hex") !== code[path]) return fail(502);
    } else {
      if (!type || /text\/html/i.test(response.headers.get("content-type") || "")) return fail(502);
      body = await response.arrayBuffer();
    }
    return new Response(request.method === "HEAD" ? null : body, {headers: {...headers,"Content-Type":type}});
  } catch {
    return fail(502);
  }
}
