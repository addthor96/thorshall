"use strict";

// Only a verified Twitch ID may select the storage key. Rainbet information is
// supplied by the member and is never used for authentication or authorization.
function profileKey(id) {
  if (typeof id !== "string" || !/^[1-9]\d{0,19}$/.test(id)) throw new Error("Invalid Twitch ID");
  return "member-" + id;
}
function normalize(rainbetName, rainbetId = "") {
  if (typeof rainbetName !== "string" || typeof rainbetId !== "string") return null;
  const name = rainbetName.trim().normalize("NFC"), id = rainbetId.trim();
  if (!/[\p{L}\p{N}]/u.test(name) || !/^[\p{L}\p{M}\p{N}_.-]{1,64}$/u.test(name)) return null;
  if (id && (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !/[a-z0-9]/i.test(id))) return null;
  return { name, id };
}
async function readProfile(store, viewerId) {
  const entry = await store.getWithMetadata(profileKey(viewerId), { type: "json", consistency: "strong" });
  if (entry === null) return null;
  const profile = normalize(entry?.data?.name, entry?.data?.id);
  if (!profile || entry.data.viewerId !== viewerId || entry.data.schema !== 1) throw new Error("Invalid member profile");
  return profile;
}
module.exports = { normalize, profileKey, readProfile };
