"use strict";

(() => {
  const complete = /^(?:complete|completed)$/i;
  const otherStatus = /^(?:pending|processing|failed|cancelled|canceled|refunded|reversed|declined|rejected|expired|void|incomplete|not)$/i;
  const transactionId = /^[a-z0-9][a-z0-9_-]{2,79}$/i;
  const usd = /^(0|[1-9]\d{0,8}|[1-9]\d{0,2}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/;
  const dateWord = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*[.,]?$/i;
  const details = /^(?:total|subtotal|balance|amount|deposit|withdrawal|tip|fee|fees|received|sent|rewards?|cashback|tax)[:.]?$/i;

  function tokens(text) {
    // A visually identical copy can contain bidi marks, soft hyphens and icon objects.
    const plain = text.replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe0e\ufe0f]/gu, "")
      // A rich-text copy may include a rank image link and a linked recipient.
      // Drop their destinations before looking for amounts. Never open a link.
      .replace(/!?\[([^\]\r\n]{0,120})\]\(https?:\/\/([^\s()]{1,4096})\)/giu, (_, label, destination) => {
        if (/^static\.raincdn\.com\/[^?#]*\/rewards\/ranks\//i.test(destination)) return " ";
        if (/^(?:www\.)?rainbet\.com\/transactions\?/i.test(destination) && /[?&]modal=user(?:&|$)/i.test(destination)) return " player ";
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
      for (const word of part.match(/\S+/gu) || []) { fields.push(word); lines.push(line); }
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
    return { end: cursor, amount: whole + "." + fraction };
  }

  function parse(text) {
    if (typeof text !== "string") throw new Error("Paste your Rainbet transactions as text.");
    if (text.length > 400000) throw new Error("This paste is too long. Paste a smaller part of your history.");
    const { fields, lines } = tokens(text);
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
      const { amount, end } = readTip(fields, i + 2, fail);
      if (amounts.has(id) && amounts.get(id) !== amount) fail("the same ID has two different amounts");
      amounts.set(id, amount);
      if (amounts.size > 1000) throw new Error("Paste up to 1,000 different tips at a time.");
      start = -1;
      i = end;
    }
    return Array.from(amounts, ([id, amount]) => ({ id, amount }));
  }

  async function batch(text) {
    const rows = parse(text);
    if (!rows.length) return [];
    if (!globalThis.crypto?.subtle) throw new Error("Open this page in a secure browser window to import tips.");
    const encoder = new TextEncoder();
    return Promise.all(rows.map(async ({ id, amount }) => {
      const digest = await crypto.subtle.digest("SHA-256", encoder.encode(id));
      const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      return { id: hex, amount };
    }));
  }

  globalThis.RainbetTips = Object.freeze({ parse, batch });
})();
