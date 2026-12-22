import cleanup from "../lib/hunt-twitch-cleanup.js";

export const config = { schedule: "17 4 * * *" }; // Daily, UTC.

export default async function scheduledCleanup(_request, context) {
  const counts = await cleanup.run(context, async options => {
    const { getStore } = await import("@netlify/blobs");
    return getStore(options);
  });
  console.log("Twitch expiry cleanup", counts);
}
