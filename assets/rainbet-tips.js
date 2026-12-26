"use strict";

(() => {
  const complete = /^(?:complete|completed)$/i;
  const otherStatus = /^(?:pending|processing|failed|cancelled|canceled|refunded|reversed|declined|rejected|expired|void|incomplete|not)$/i;
  const transactionId = /^[a-z0-9][a-z0-9_-]{2,79}$/i;
  const usd = /^(0|[1-9]\d{0,8}|[1-9]\d{0,2}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/;
  const dateWord = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*[.,]?$/i;
  const details = /^(?:total|subtotal|balance|amount|deposit|withdrawal|tip|fee|fees|received|sent|rewards?|cashback|tax)[:.]?$/i;

  function tokens(text, linked) {
    // Keep labels separate from the fields used to validate amounts. The same
    // "player" placeholder is used in both the old and new payment paths.
    const labels = [];
    let labelIndex = 0;
    const marker = "\u0000";
    if (linked) text = text.replaceAll(marker, "\u0001");
    // A visually identical copy can contain bidi marks, soft hyphens and icon objects.
    const plain = text.replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe0e\ufe0f]/gu, "")
      // A rich-text copy may include a rank image link and a linked recipient.
      // Drop their destinations before looking for amounts. Never open a link.
      .replace(/!?\[([^\]\r\n]{0,120})\]\(https?:\/\/([^\s()]{1,4096})\)/giu, (_, label, destination) => {
        if (/^static\.raincdn\.com\/[^?#]*\/rewards\/ranks\//i.test(destination)) return " ";
        if (/^(?:www\.)?rainbet\.com\/transactions\?/i.test(destination) && /[?&]modal=user(?:&|$)/i.test(destination)) {
          if (!linked) return " player ";
          labels.push(label);
          return " " + marker + " ";
        }
        return " " + label + " ";
      })
      .replace(/[\ufffc✓✔☑✅📋]/gu, " ")
      .replace(/\\\$/g, "$").replace(/＄/g, "$")
      .replace(/\bUS\$/gi, "$")
      .replace(/([^\s+\-−(])(?=\$)/gu, "$1 ")
      .replace(/\bTipSent\b/gi, "Tip Sent")
      .replace(/(\$\s*[\d,]+(?:\.\d{1,2})?)(?=(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}\b|Today\b|Yesterday\b))/giu, "$1 ")
      .replace(/(\d:\d\d\s*[ap]m)(?=Complete(?:d)?\b)/giu, "$1 ")
      .replace(/(\$\s*[\d,]+)\s*\.\s*(\d{1,2})(?=\s|$)/gu, "$1.$2");
    const fields = [], lines = [];
    let line = 0;
    for (const part of plain.split(/\r\n?|\n/)) {
      line++;
      for (const word of part.match(/\S+/gu) || []) {
        if (linked && word === marker) {
          linked.set(fields.length, labels[labelIndex++]);
          fields.push("player");
        } else fields.push(word);
        lines.push(line);
      }
    }
    return { fields, lines };
  }

  function readTip(fields, first, fail) {
    // Keep the search inside this tip. A recipient may span several words, but
    // never borrow a price from another transaction, date or balance line.
    const name = [];
    let cursor = first;
    while (cursor < fields.length && name.length < 6) {
      const word = fields[cursor];
      if (word.startsWith("$") || /^USD$/i.test(word) || (usd.test(word) && /^USD$/i.test(fields[cursor + 1]))) break;
      if (complete.test(word) || otherStatus.test(word) || details.test(word) ||
          !/^[@\p{L}\p{N}\p{M}_.*…'’\u2022-]+$/u.test(word) || /^[.+\-−]+$/.test(word) && !/^\.\.\.$/.test(word)) {
        fail("the recipient or USD amount is missing");
      }
      name.push(word);
      cursor++;
    }
    if (!name.length || name.join(" ").length > 100 || /^(?:to|user:)$/i.test(name.join(" "))) fail("the recipient is missing");
    const prefix = /^USD$/i.test(fields[cursor]);
    if (prefix) cursor++;
    let token = fields[cursor] || "";
    const dollar = token.startsWith("$");
    if (dollar) token = token === "$" ? fields[++cursor] : token.slice(1);
    const suffix = /^USD$/i.test(fields[cursor + 1]);
    if (!dollar && !prefix && !suffix) fail("the USD amount is missing");
    const match = usd.exec(token);
    if (!match) fail("the USD amount could not be read");
    if (suffix) cursor++;
    const whole = match[1].replaceAll(",", ""), fraction = (match[2] || "").padEnd(2, "0");
    const cents = Number(whole + fraction);
    if (!cents || cents > 10000000000) fail("the amount is outside the supported range");
    const next = fields[cursor + 1] || "";
    // Distinguish a day-first date from a second value or split amount.
    const dateFollows = (/^(?:[1-9]|0[1-9]|[12]\d|3[01])[.,]?$/.test(next) && dateWord.test(fields[cursor + 2])) ||
      /^\d{1,2}\.\d{1,2}\.\d{4},?$/.test(next);
    if (!dateFollows && (/^[\d.,$]+$/.test(next) || next.startsWith("$") ||
        (/^[a-z]{3}$/i.test(next) && !dateWord.test(next)))) fail("the currency or amount is ambiguous");
    return { end: cursor, amount: whole + "." + fraction, nameLength: name.length };
  }

  const rank = /^(?:unranked|wood|iron|bronze|silver|gold|platinum|emerald|sapphire|diamond|ruby|obsidian|black[- ]?diamond)$/i;
  function displayName(fields, lines, linked, first, length, id) {
    const words = fields.slice(first, first + length);
    if (/^to$/i.test(words[0])) { words.shift(); first++; }
    if (words.some(word => /^(?:sender|from|by|via|to)$/i.test(word))) return;
    const hasLevel = words.length > 2 && /^(?:[1-6]|I{1,3}|IV|VI?)$/i.test(words[1]);
    // Preserve multiword names such as Ruby Lee. A rank needs a separate
    // line, a level, or an explicitly linked player alongside it.
    if (words.length > 1 && rank.test(words[0]) &&
        (lines[first] !== lines[first + 1] || hasLevel || linked.has(first + 1))) {
      words.shift(); first++;
      if (hasLevel) { words.shift(); first++; }
    }
    if (!words.length) return;
    const profiles = words.filter((word, index) => linked.has(first + index));
    if (profiles.length && words.length !== 1) return;
    let name;
    if (profiles.length === 1) {
      // Use just the visible label. A truncated label must stay truncated.
      name = linked.get(first);
    } else {
      // Multiple unrecognised lines could contain a sender or other fields.
      if (lines[first] !== lines[first + words.length - 1]) return;
      name = words.join(" ");
    }
    name = name.trim().replace(/\s+/gu, " ");
    if (!name || name.length > 100 || !/^[ @\p{L}\p{N}\p{M}_.*…'’•-]+$/u.test(name) ||
        !/[\p{L}\p{N}]/u.test(name) || /(?:^| )(?:sender|from|by|to|via|https?|www|transaction|copy|sent)(?: |$)/i.test(name) ||
        /(?:^www\.|\.(?:com|net|org|gg|io|co|dev|app|xyz)\b)/i.test(name) ||
        name.split(" ").some(part => part.replace(/^@/, "") === id)) return;
    return name;
  }

  // Read only a date immediately after this amount. Do not infer a year,
  // timezone or payout time from the clock on the device doing the import.
  const weekday = /^(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)[.,]? /i;
  const month = /^(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?$/i;
  const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  const namedDate = /^(?:([a-z]+\.?) (\d{1,2})|(\d{1,2})\.? ([a-z]+\.?))(?:,? (\d{4}))?(?=[, ]|$)/i;
  const numericDate = /^(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2})\.(\d{1,2})\.(\d{4}))(?=[T, ]|$)/;
  const clock = /^(?:,? (?:at )?|T)(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(?: ?([ap]m))?(?:Z| (?:UTC|GMT)(?:[+-]\d\d?(?::[0-5]\d)?)?| ?[+-]\d\d:[0-5]\d)?(?= |$)/i;
  function displayedTime(fields, first) {
    const text = fields.slice(first, first + 10).join(" ").slice(0, 80);
    let date = text.match(weekday)?.[0] || "";
    const rest = text.slice(date.length);
    const relative = rest.match(/^(?:Yesterday|Today)(?=[, ]|$)/i);
    if (relative) date += relative[0];
    else {
      let year, m, day;
      const named = rest.match(namedDate), numeric = rest.match(numericDate);
      if (named) {
        const label = named[1] || named[4];
        if (!month.test(label)) return;
        m = months.indexOf(label.slice(0, 3).toLowerCase()) + 1;
        year = Number(named[5] || 2000); // Leap day is possible with no year.
        day = Number(named[2] || named[3]);
        date += named[0];
      } else if (numeric) {
        year = Number(numeric[1] || numeric[6]);
        m = Number(numeric[2] || numeric[5]);
        day = Number(numeric[3] || numeric[4]);
        date += numeric[0];
      } else return;
      if (m < 1 || m > 12 || day < 1 || day > new Date(Date.UTC(year, m, 0)).getUTCDate()) return;
    }
    const tail = text.slice(date.length), time = tail.match(clock);
    if (time) {
      const hour = Number(time[1]);
      if (time[3] ? hour < 1 || hour > 12 : hour > 23) return;
      date += time[0];
    } else if (/^(?:,|T| (?:at |\d))/i.test(tail)) return;
    if (date.length <= 64) return date;
  }

  function collect(text, withHistory) {
    if (typeof text !== "string") throw new Error("Paste your Rainbet transactions as text.");
    if (text.length > 400000) throw new Error("This paste is too long. Paste a smaller part of your history.");
    const linked = withHistory ? new Map() : null;
    const { fields, lines } = tokens(text, linked);
    const amounts = new Map();
    let start = -1, number = 0;
    for (let i = 0; i < fields.length; i++) {
      if (complete.test(fields[i])) {
        start = /^not$/i.test(fields[i - 1]) ? -1 : i;
        continue;
      }
      if (otherStatus.test(fields[i])) start = -1;
      if (start < 0 || !/^tip$/i.test(fields[i]) || !/^sent$/i.test(fields[i + 1])) continue;
      number++;
      const fail = reason => {
        throw new Error("Check completed tip " + number + " (line " + lines[start] + ") — " + reason + ". Nothing added.");
      };
      const id = fields[start + 1];
      const copiedLabel = i === start + 3 && /^copy$/i.test(fields[start + 2]);
      if ((i !== start + 2 && !copiedLabel) || !transactionId.test(id)) fail("the transaction ID could not be read");
      const { amount, end, nameLength } = readTip(fields, i + 2, fail);
      const row = amounts.get(id) || { id, amount };
      if (row.amount !== amount) fail("the same ID has two different amounts");
      if (withHistory) {
        const recipient = displayName(fields, lines, linked, i + 2, nameLength, id);
        const tipDate = displayedTime(fields, end + 1);
        if (recipient && !row.recipient) row.recipient = recipient;
        if (tipDate && !row.tipDate) row.tipDate = tipDate;
      }
      amounts.set(id, row);
      if (amounts.size > 1000) throw new Error("Paste up to 1,000 different tips at a time.");
      start = -1;
      i = end;
    }
    return Array.from(amounts.values());
  }

  function parse(text) { return collect(text, false); }
  async function prepare(text, withHistory) {
    const rows = collect(text, withHistory);
    if (!rows.length) return [];
    if (!globalThis.crypto?.subtle) throw new Error("Open this page in a secure browser window to import tips.");
    const encoder = new TextEncoder();
    return Promise.all(rows.map(async ({ id, ...tip }) => {
      const digest = await crypto.subtle.digest("SHA-256", encoder.encode(id));
      const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      return { id: hex, ...tip };
    }));
  }

  function batch(text) { return prepare(text, false); }
  function historyBatch(text) { return prepare(text, true); }
  globalThis.RainbetTips = Object.freeze({ parse, batch, historyBatch });
})();
