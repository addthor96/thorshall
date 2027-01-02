"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const panel = $("giveaways-panel");
  if (!panel) return;
  const API = "/.netlify/functions/giveaways";
  const EXPIRED = "thorshall:admin-session-expired";
  const amount = $("giveaway-amount"), submit = $("giveaway-submit"), retry = $("giveaway-retry");
  const total = $("giveaway-total"), tips = $("giveaway-tips"), history = $("giveaway-history");
  const historyButton = $("giveaway-history-tab"), log = $("giveaway-log");
  const search = $("giveaway-search"), restore = $("giveaway-restore"), rows = $("giveaway-log-rows");
  const pageSize = 20;
  let records = null, page = 0;
  const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const money = minor => "$" + whole.format(BigInt(minor) / 100n) + "." + (BigInt(minor) % 100n).toString().padStart(2, "0");
  let saved = null, pending = null, busy = false, locked = false, leaving = false, loadFailed = false, generation = 0;
  const controllers = new Set();
  const undoButtons = [];

  function message(text, error = false) {
    $("giveaway-status").textContent = text;
    $("giveaway-status").dataset.state = error ? "error" : "ready";
    $("giveaway-error").textContent = error ? text : "";
    $("giveaway-error").hidden = !error;
  }

  function controls() {
    const reading = log && !log.hidden;
    const unavailable = !saved || busy || locked || leaving || Boolean(pending) || reading;
    tips.disabled = unavailable;
    amount.disabled = unavailable;
    submit.disabled = unavailable;
    submit.textContent = busy && pending?.method === "POST" ? "Recording…" : "Record giveaway";
    retry.hidden = locked || leaving || (!pending && !loadFailed);
    retry.disabled = busy || locked || leaving;
    retry.textContent = pending ? "Retry same save" : "Try again";
    for (const button of undoButtons) button.disabled = unavailable;
    history.setAttribute("aria-busy", String(busy));
    if (log) {
      const blocked = locked || leaving || Boolean(pending) || busy;
      historyButton.disabled = blocked || reading;
      search.disabled = restore.disabled = blocked || !records;
      $("giveaway-log-refresh").disabled = blocked;
      rows.setAttribute("aria-busy", String(busy));
    }
  }

  function clearPrivate() {
    generation += 1;
    controllers.forEach(controller => controller.abort());
    controllers.clear();
    saved = null; pending = null; busy = false; loadFailed = false;
    amount.value = "";
    if (log) {
      clearLog();
      log.hidden = true;
      if (log.open) log.close();
    }
    total.textContent = "—"; tips.value = "";
    history.replaceChildren(); undoButtons.length = 0;
    $("giveaway-empty").hidden = true;
    $("giveaway-error").hidden = true;
    $("giveaway-error").textContent = "";
    controls();
  }

  function lock() {
    if (locked) return;
    locked = true;
    clearPrivate();
    message("Sign in again to manage giveaways.", true);
    window.__thorshallAdminExpired = true;
    if (typeof window.dispatchEvent === "function") window.dispatchEvent(new Event(EXPIRED));
  }

  async function request(method, body, fullHistory = false) {
    const sequence = generation, controller = new AbortController();
    controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      if (window.thorshallOwnerReady) await window.thorshallOwnerReady();
      const response = await fetch(fullHistory ? API + "?history=1" : API, { method, credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: method === "GET" ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json", "X-Thorshall-Request": "giveaways" },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      if ((response.status === 401 || response.status === 403) && sequence === generation && !leaving) lock();
      let data;
      try { data = await response.json(); } catch { data = null; }
      if (!response.ok || !data || data.ok !== true) {
        const error = new Error(data?.error || "Giveaway data is unavailable."); error.status = response.status; throw error;
      }
      return data;
    } finally { clearTimeout(timeout); controllers.delete(controller); }
  }

  function validate(data, fullHistory = false) {
    if (data.currency !== "USD" || !Number.isSafeInteger(data.totalMinor) || data.totalMinor < 0 ||
      !Number.isSafeInteger(data.count) || data.count < 0 || !Number.isSafeInteger(data.revision) || data.revision < 0 ||
      !Array.isArray(data.entries) || data.entries.length > (fullHistory ? 5000 : 20) || new Set(data.entries.map(row => row?.id)).size !== data.entries.length) throw new Error("Invalid giveaway data.");
    for (const row of data.entries) {
      if (!row || typeof row.id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(row.id) || !Number.isSafeInteger(row.amountMinor) || row.amountMinor <= 0 ||
        !["recorded", "void"].includes(row.status) || typeof row.createdAt !== "string" || !Number.isFinite(Date.parse(row.createdAt))) throw new Error("Invalid giveaway record.");
      if ((row.recipient != null && typeof row.recipient !== "string") ||
          (row.tipDate != null && typeof row.tipDate !== "string")) throw new Error("Invalid giveaway details.");
    }
    if (fullHistory) {
      const active = data.entries.filter(entry => entry.status === "recorded");
      if (active.length !== data.count || active.reduce((sum, entry) => sum + entry.amountMinor, 0) !== data.totalMinor)
        throw new Error("Incomplete giveaway history.");
    }
    return data;
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function render(data) {
    saved = validate(data);
    loadFailed = false;
    total.textContent = money(data.totalMinor);
    history.replaceChildren(); undoButtons.length = 0;
    $("giveaway-empty").hidden = data.entries.length !== 0;
    for (const entry of data.entries) {
      const row = element("article", null, "giveaway-record" + (entry.status === "void" ? " is-void" : ""));
      const detail = element("div");
      const time = new Date(entry.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
      detail.append(element("strong", money(entry.amountMinor)), element("span", time));
      row.append(detail);
      if (entry.status === "void") row.append(element("span", "Undone", "giveaway-record-state"));
      else {
        const button = element("button", "Undo", "quiet-button"); button.type = "button";
        button.setAttribute("aria-label", "Undo giveaway of " + money(entry.amountMinor) + " recorded " + time);
        button.addEventListener("click", () => undo(entry.id));
        undoButtons.push(button); row.append(button);
      }
      history.append(row);
    }
    controls();
  }

  async function load() {
    if (locked || leaving || busy || pending) return;
    if (log && !log.hidden) return loadLog();
    const sequence = ++generation;
    busy = true; loadFailed = false; controls(); message("Loading giveaway total…");
    try {
      const data = validate(await request("GET"));
      if (sequence !== generation || locked || leaving) return;
      render(data); message("New completed tips are added on paste.");
    } catch {
      if (sequence !== generation || locked || leaving) return;
      saved = null; loadFailed = true; total.textContent = "—"; history.replaceChildren(); undoButtons.length = 0; $("giveaway-empty").hidden = true;
      message("Giveaway total unavailable. Try again before recording an amount.", true);
    } finally { if (sequence === generation && !locked && !leaving) { busy = false; controls(); } }
  }

  async function savePending() {
    if (!pending || busy || locked || leaving || !saved) return;
    const operation = pending, sequence = generation;
    const isBatch = Array.isArray(operation.body.tips);
    busy = true; controls(); message(isBatch ? "Updating total…" : operation.method === "POST" ? "Recording giveaway…" : "Undoing giveaway…");
    try {
      const data = validate(await request(operation.method, operation.body));
      if (sequence !== generation || locked || leaving) return;
      pending = null; busy = false;
      if (operation.method === "POST" && !isBatch) amount.value = "";
      render(data);
      if (isBatch) {
        message(data.duplicate
          ? data.updated > 0 ? "History updated. Total unchanged." : "Already counted. Total unchanged."
          : "Total updated.");
        tips.focus();
        return;
      }
      message(operation.method === "POST" ? "Giveaway recorded. Total updated." : "Giveaway undone. Total updated.");
      if (operation.method === "POST") amount.focus();
    } catch (error) {
      if (sequence !== generation || locked || leaving) return;
      busy = false;
      if (error.status && error.status >= 400 && error.status < 500) {
        pending = null;
        if (error.status === 409 && !isBatch) { saved = null; loadFailed = true; total.textContent = "—"; history.replaceChildren(); undoButtons.length = 0; $("giveaway-empty").hidden = true; message("The giveaway history changed. Reload it before trying again.", true); }
        else message(error.message || "Check the amount and try again.", true);
      } else if (error.status === 503 && error.message.startsWith("The amount is recorded.")) {
        message("Amount recorded. Retry the same save to finish the private history.", true);
      } else message("The save was not confirmed. Retry the same save to check it safely.", true);
      controls();
    }
  }

  async function importTips(text) {
    if (!text.trim() || !saved || pending || busy || locked || leaving || (log && !log.hidden)) return;
    const sequence = generation;
    busy = true; controls(); message("Checking tips…");
    let batch;
    try {
      if (!globalThis.RainbetTips) throw new Error("Reload the page to enable tip imports.");
      const parser = globalThis.RainbetTips;
      batch = parser.historyBatch ? await parser.historyBatch(text) : await parser.batch(text);
    } catch (error) {
      if (sequence === generation && !locked && !leaving) message(error.message || "Could not read these tips.", true);
    } finally {
      if (sequence === generation) { busy = false; controls(); }
    }
    if (!batch || sequence !== generation || locked || leaving) return;
    if (!batch.length) { message("No completed outgoing tips found."); return; }
    // Preserve one-paste entry for normal batches. Larger batches can push
    // records outside the 20 entries that the owner can review and undo.
    if (batch.length > 20) {
      const minor = batch.reduce((sum, row) => sum + BigInt(row.amount.replace(".", "")), 0n);
      const warning = "This paste contains " + batch.length + " completed tips totaling " + money(minor) +
        " before checking for previously recorded tips. Only the 20 most recent entries have an Undo button. Import this batch?";
      if (!window.confirm(warning)) {
        message("Import cancelled. No tips were added.");
        tips.focus();
        return;
      }
    }
    pending = { method: "POST", body: { tips: batch } };
    return savePending();
  }

  // A paste is parsed locally. Only the selected fields leave the browser.
  function listenForPaste(field, accept, feedback) {
    field.addEventListener("paste", event => {
      if (!event.clipboardData) return;
      event.preventDefault();
      field.value = "";
      return accept(event.clipboardData.getData("text/plain"));
    });
    field.addEventListener("input", event => {
      const text = field.value;
      field.value = "";
      if (event.inputType === "insertFromPaste") return accept(text);
      feedback("Paste the transaction history here.");
    });
  }
  listenForPaste(tips, importTips, message);

  // History has its own owner-only read. Keep the original, limited undo list
  // separate so an archive refresh can never change the active undo revision.
  const utc = new Intl.DateTimeFormat("en-US", {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    second: "2-digit", timeZone: "UTC"
  });
  function note(id, text, error = false) {
    $(id).dataset.state = error ? "error" : "ready";
    $(id).textContent = text;
  }
  function clearLog(reset = true) {
    records = null;
    rows.replaceChildren();
    $("giveaway-log-table").hidden = $("giveaway-pages").hidden = true;
    $("giveaway-log-total").textContent = "—";
    $("giveaway-page").textContent = "";
    note("giveaway-log-status", "");
    restore.value = "";
    if (reset) {
      page = 0;
      search.value = "";
      $("giveaway-repair").open = false;
      note("giveaway-restore-status", "");
    }
  }

  function logRow(entry) {
    const undone = entry.status === "void";
    const row = element("tr", null, undone ? "is-void" : "");
    const people = element("td"), state = element("td"), when = element("td");
    // Only use the sender alias. Do not derive it from the clipboard or session.
    people.append(element("span", "Thor", "gift-sender"), element("span", " → ", "gift-arrow"),
      element("bdi", entry.recipient || "Not recorded", entry.recipient ? "" : "gift-muted"));
    const type = entry.source === "tip" ? "Tip sent" : entry.source === "manual" ? "Manual entry" : "Giveaway";
    state.append(element("span", undone ? "Undone" : "Complete", "gift-state"), element("small", type));
    when.append(element("span", entry.tipDate || "Original time unavailable", entry.tipDate ? "" : "gift-muted"),
      element("small", "Saved " + utc.format(new Date(entry.createdAt)) + " UTC"));
    if (undone && entry.voidedAt && Number.isFinite(Date.parse(entry.voidedAt))) {
      when.append(element("small", "Undone " + utc.format(new Date(entry.voidedAt)) + " UTC"));
    }
    row.append(people, state, when, element("td", money(entry.amountMinor), "gift-usd"));
    return row;
  }

  function renderLog() {
    if (!records || locked || leaving || log.hidden) return;
    const term = search.value.trim().toLowerCase();
    const matches = term ? records.filter(row => row.recipient?.toLowerCase().includes(term)) : records;
    const count = matches.length;
    const pages = Math.max(1, Math.ceil(count / pageSize));
    page = Math.min(pages - 1, Math.max(0, page));
    const start = page * pageSize;
    const visible = matches.slice(start, start + pageSize);
    rows.replaceChildren(...visible.map(logRow));
    $("giveaway-log-table").hidden = !count;
    $("giveaway-pages").hidden = pages <= 1;
    $("giveaway-prev").disabled = page === 0;
    $("giveaway-next").disabled = page + 1 >= pages;
    $("giveaway-page").textContent = "Page " + (page + 1) + " of " + pages;
    note("giveaway-log-status", count
      ? (pages > 1 ? (start + 1) + "–" + (start + visible.length) + " of " : "") + count +
        (term ? (count === 1 ? " match" : " matches") : (count === 1 ? " entry" : " entries")) + " · Latest imports first"
      : term ? "No matching recipients." : "No giveaways recorded yet.");
  }

  async function loadLog() {
    if (leaving || locked || pending || busy || log.hidden) return;
    const sequence = ++generation;
    busy = true;
    clearLog(false);
    controls();
    note("giveaway-log-status", "Loading private history…");
    try {
      const data = validate(await request("GET", null, true), true);
      if (sequence !== generation || leaving || locked || log.hidden) return;
      records = data.entries;
      $("giveaway-log-total").textContent = money(data.totalMinor);
      renderLog();
    } catch {
      if (sequence !== generation || leaving || locked || log.hidden) return;
      clearLog(false);
      note("giveaway-log-status", "History unavailable. Refresh to try again.", true);
    } finally {
      if (sequence === generation) { busy = false; controls(); }
    }
  }

  async function restoreDetails(text) {
    if (busy || pending || locked || leaving || !records || log.hidden || !text.trim()) return;
    const sequence = ++generation;
    const feedback = (text, error) => note("giveaway-restore-status", text, error);
    busy = true;
    controls();
    feedback("Checking previous tips…");
    let submitted = false;
    try {
      if (!globalThis.RainbetTips?.historyBatch) {
        feedback("Reload to enable name and date recovery.", true);
        return;
      }
      const tips = await globalThis.RainbetTips.historyBatch(text);
      if (sequence !== generation || locked || leaving || log.hidden) return;
      if (!tips.length) { feedback("No completed outgoing tips found."); return; }
      submitted = true;
      const result = await request("POST", { tips, detailsOnly: true });
      if (sequence !== generation || locked || leaving || log.hidden) return;
      if (![result.matched, result.updated, result.skipped].every(n => Number.isSafeInteger(n) && n >= 0))
        throw new Error();
      feedback(result.matched + " matched · " + result.updated + " updated · " + result.skipped + " skipped. No giveaways added.");
    } catch (error) {
      if (sequence !== generation || locked || leaving || log.hidden) return;
      feedback(submitted ? "Couldn’t confirm the update. Check history before pasting again." :
        error.message || "Couldn’t read these tips.", true);
    } finally {
      if (sequence === generation && !locked && !leaving) {
        busy = false;
        if (submitted) await loadLog();
        else controls();
      }
    }
  }

  if (log) {
    historyButton.addEventListener("click", () => {
      if (busy || pending || leaving || locked || !log.hidden) return;
      clearLog();
      log.hidden = false;
      log.showModal();
      log.scrollTop = 0;
      return loadLog();
    });
    $("giveaway-log-close").addEventListener("click", () => log.close());
    log.addEventListener("close", () => {
      if (log.hidden || log.open) return;
      log.hidden = true;
      generation += 1;
      controllers.forEach(controller => controller.abort());
      busy = false;
      clearLog();
      controls();
      if (!leaving && !locked) {
        historyButton.focus();
        return load();
      }
    });
    search.addEventListener("input", () => { page = 0; renderLog(); });
    $("giveaway-prev").addEventListener("click", () => { page--; renderLog(); log.scrollTop = 0; });
    $("giveaway-next").addEventListener("click", () => { page++; renderLog(); log.scrollTop = 0; });
    $("giveaway-log-refresh").addEventListener("click", loadLog);
    listenForPaste(restore, restoreDetails, text => note("giveaway-restore-status", text));
  }

  function undo(entryId) {
    if (!saved || pending || busy || locked || leaving || (log && !log.hidden)) return;
    pending = { method: "PATCH", body: { requestId: crypto.randomUUID(), entryId, expectedRevision: saved.revision } };
    savePending();
  }

  $("giveaway-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!saved || pending || busy || locked || leaving || (log && !log.hidden)) return;
    const raw = amount.value.trim();
    if (!/^(0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(raw) || Number(raw) <= 0 || Number(raw) > 100000000) { message("Enter a USD amount such as 100 or 100.50.", true); amount.focus(); return; }
    pending = { method: "POST", body: { requestId: crypto.randomUUID(), amount: raw } };
    savePending();
  });
  retry.addEventListener("click", () => pending ? savePending() : load());
  $("refresh-all").addEventListener("click", () => { if (!pending && !busy && !locked && !leaving) load(); });
  window.addEventListener(EXPIRED, lock);
  window.addEventListener("beforeunload", event => { if (pending) { event.preventDefault(); event.returnValue = ""; } });
  window.addEventListener("pagehide", () => { leaving = true; clearPrivate(); message("Giveaway data cleared."); });
  window.addEventListener("pageshow", event => { if (event.persisted) { leaving = false; locked = false; window.__thorshallAdminExpired = false; load(); } });
  if (window.__thorshallAdminExpired) lock(); else load();
})();
