// Loaded only on the owner's Twitch-backed workspace and its empty resume page.
// The server checks both browser cookies and verifies ownership on every renewal.
(() => {
  "use strict";
  const resume = document.body.hasAttribute("data-owner-resume");
  const status = document.getElementById("owner-resume-status");
  const retry = document.getElementById("owner-resume-retry");
  const expired = "thorshall:admin-session-expired";
  let renewAt = 0, expiresAt = 0, timer, flight, channel;
  let away = false, signedOut = false, leaving = false;

  function setLifetime(seconds, start) {
    const duration = Math.min(seconds, 900) * 1000;
    expiresAt = start + duration;
    renewAt = expiresAt - Math.min(180000, duration / 2);
  }
  // Include the time spent downloading this page in the initial grant's age.
  setLifetime(Number(document.currentScript?.dataset.grantSeconds) || 0, window.performance?.timeOrigin || Date.now());
  if (expiresAt - Date.now() < 30000) renewAt = 0;

  function pause() {
    clearTimeout(timer);
    flight?.controller.abort();
    flight = null;
  }
  function schedule(delay) {
    clearTimeout(timer);
    if (!resume && !document.hidden && !away && !signedOut && !leaving) {
      timer = setTimeout(check, Math.max(1000, delay));
    }
  }
  function deny() {
    if (signedOut) return;
    signedOut = true;
    pause();
    if (resume) {
      status.textContent = "Sign in again from the home page to open Admin.";
      retry.hidden = true;
    } else {
      window.dispatchEvent(new Event(expired));
      location.replace("/");
    }
  }
  function retryManually() {
    status.textContent = "Couldn’t restore Admin. Check that cookies are allowed and try again.";
    retry.hidden = false;
  }
  async function renew(request) {
    const started = Date.now();
    const timeout = setTimeout(() => request.controller.abort(), 10000);
    try {
      const response = await fetch("/.netlify/functions/hall-owner", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "X-Thorshall-Request": "renew-admin" }, signal: request.controller.signal
      });
      if (flight !== request) return false;
      if (response.status === 401 || response.status === 403) {
        deny();
        return false;
      }
      const data = response.ok && await response.json();
      if (flight !== request) return false;
      if (data?.ok !== true || !Number.isSafeInteger(data.expiresIn) || data.expiresIn < 1) {
        throw new Error("Admin renewal unavailable");
      }
      setLifetime(data.expiresIn, started);
      if (resume) {
        // Do not reload indefinitely if this browser blocked Set-Cookie.
        history.replaceState({ ...history.state, thOwnerResume: true }, "");
        location.reload();
      } else {
        schedule(renewAt - Date.now());
      }
      return Date.now() < expiresAt;
    } catch {
      if (flight !== request) return false;
      if (resume) retryManually();
      else schedule(15000);
      // A brief outage doesn't invalidate a grant with time left to finish.
      // Don't repeat the failed renewal for every row in the dashboard.
      const usable = Date.now() + 30000 < expiresAt;
      if (usable) renewAt = Math.min(Date.now() + 15000, expiresAt - 30000);
      return usable;
    } finally {
      clearTimeout(timeout);
      if (flight === request) flight = null;
    }
  }
  function check(forRequest = false) {
    if (away || signedOut || leaving) return false;
    if (flight) return flight.promise;
    if (!resume && Date.now() < renewAt) {
      schedule(renewAt - Date.now());
      return true;
    }
    if (document.hidden && forRequest !== true) return false;
    if (resume) {
      status.textContent = "Checking your sign-in…";
      retry.hidden = true;
    }
    const request = flight = { controller: new AbortController() };
    return request.promise = renew(request);
  }

  window.addEventListener("pagehide", () => {
    away = true;
    pause();
    if (leaving) channel?.postMessage("owner-logout");
    channel?.close();
    channel = null;
  });
  if (resume) {
    retry.addEventListener("click", check);
    if (history.state?.thOwnerResume) retryManually();
    else if (document.hidden) document.addEventListener("visibilitychange", check, { once: true });
    else check();
    return;
  }
  if (history.state?.thOwnerResume) {
    const { thOwnerResume, ...rest } = history.state;
    history.replaceState(rest, "");
  }
  // Wait before starting any protected operation. Never replay a data request.
  window.thorshallOwnerReady = async () => {
    if (!await check(true) || signedOut || away || leaving) {
      const error = new Error(signedOut ? "Sign in again to open Admin." : "Couldn’t verify Admin. Try again.");
      error.status = signedOut ? 401 : 503;
      throw error;
    }
  };
  function watchTabs() {
    try {
      channel = new BroadcastChannel("th:account");
      channel.onmessage = ({ data }) => {
        if (away || leaving) return;
        if (data === "owner-logout") deny();
        if (data === "check") {
          pause();
          expiresAt = renewAt = 0;
          check();
        }
      };
    } catch {} // The server still verifies requests without cross-tab messaging.
  }
  window.addEventListener(expired, () => { signedOut = true; pause(); });
  document.addEventListener("click", event => {
    const link = event.target.closest("a[href]");
    if (!event.target.closest("#th-logout") && !(link && link.origin === location.origin &&
      link.pathname === "/.netlify/functions/stats-session" && new URL(link.href).searchParams.get("logout") === "1")) return;
    leaving = true;
    pause();
    // A failed sign-out or a cancelled unsaved-changes prompt leaves us here.
    timer = setTimeout(() => { leaving = false; check(); }, 12000);
  }, true);
  document.addEventListener("visibilitychange", () => {
    if (leaving) return;
    if (document.hidden) clearTimeout(timer);
    else check();
  });
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    if (leaving || signedOut) { location.replace("/"); return; }
    away = false;
    expiresAt = renewAt = 0;
    watchTabs();
    check();
  });
  watchTabs();
  check();
})();
