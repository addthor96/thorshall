"use strict";

const predictions = require("./hunt-predictions");
const hunts = require("./bonus-hunts");
const { predictionAuthInfo } = require("./hunt-twitch-auth");
const { normalize, profileKey, readProfile } = require("./hall-profile-values");
const { PredictionError, HEADERS, MAX_BODY_BYTES } = predictions;
const json = (statusCode, data) => ({ statusCode, headers: { ...HEADERS }, body: JSON.stringify(data) });
const reject = (status, error) => json(status, { ok: false, error });

function createHandler({ connectHunts, connectPredictions, authInfoFor = predictionAuthInfo, isOwner = hunts.isOwner }) {
  return async function handle(event) {
    try {
      const method = event.httpMethod;
      if (!["GET", "POST"].includes(method)) return reject(405, "Method not allowed.");
      const url = predictions.urlFor(event);
      const headers = new Headers(event.headers);
      const origin = headers.get("origin"), site = headers.get("sec-fetch-site");
      if (headers.get("x-thorshall-request") !== "hall-profile" || (site && site !== "same-origin")
          || ((origin || method === "POST") && origin !== url.origin)) return reject(403, "Open your profile on Thor's Hall.");

      const query = event.queryStringParameters || {};
      if (Object.keys(query).length) {
        if (method !== "GET" || Object.keys(query).length !== 1 || typeof query.hunt !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(query.hunt))
          return reject(400, "Invalid profile request.");
        if (!isOwner(event)) return reject(403, "Admin sign-in required.");
        const { record, hunt } = await predictions.readHunt(await connectHunts(event), query.hunt, event);
        const { ledger } = await predictions.readLedger(await connectPredictions(event), hunt);
        const entries = predictions.eligibleEntries(ledger, record, hunt).map(entry => {
          const details = entry.authKind === "twitch" && entry.rainbet ? normalize(entry.rainbet.name, entry.rainbet.id) : null;
          return { username: entry.username, amountMinor: entry.amountMinor, rainbetName: details?.name || "", rainbetId: details?.id || "" };
        });
        return json(200, { ok: true, currency: hunt.currency, entries });
      }

      const auth = await authInfoFor(event);
      const viewer = auth?.authConfigured && predictions.verifiedUser(auth.viewer);
      if (!viewer) return reject(401, "Sign in with Twitch to open your profile.");
      const store = await connectPredictions(event);
      let profile;
      if (method === "GET") {
        profile = await readProfile(store, viewer.id);
      } else {
        if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers.get("content-type") || "")) return reject(415, "Send JSON.");
        if (typeof event.body !== "string" || Buffer.byteLength(event.body) > MAX_BODY_BYTES) return reject(413, "Profile too large.");
        let input;
        try { input = JSON.parse(event.body); } catch { return reject(400, "Invalid profile."); }
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !["viewerId", "rainbetName", "rainbetId"].includes(key))) return reject(400, "Invalid profile fields.");
        if (input.viewerId !== viewer.id) return reject(409, "Your Twitch account changed. Reopen your profile.");
        profile = normalize(input.rainbetName, input.rainbetId);
        // Older profiles can be opened without an ID, but every save needs both fields.
        if (!profile?.id) return reject(400, "Enter a valid Rainbet username and ID.");
        const result = await store.setJSON(profileKey(viewer.id), { schema: 1, viewerId: viewer.id, ...profile }, {});
        if (result?.modified !== true) throw new Error("Profile save unconfirmed");
      }
      return json(200, { ok: true, viewerId: viewer.id, login: viewer.login, rainbetName: profile?.name || "", rainbetId: profile?.id || "" });
    } catch (error) {
      if (error instanceof PredictionError) return reject(error.status, error.message);
      return reject(503, "Profile unavailable. Try again shortly.");
    }
  };
}
module.exports = { createHandler };
