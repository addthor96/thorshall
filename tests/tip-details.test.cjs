"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
require("../assets/rainbet-tips.js");
const { batch, historyBatch } = globalThis.RainbetTips;
const tip = (id, name, amount, time) =>
  ["Complete", id, "Tip Sent", name, amount, time].filter(Boolean).join("\n");
const linked = name => "[" + name + "](https://rainbet.com/transactions?modal=user&user=private-id)";

test("owner history keeps only displayed names and times, preserving paste order and existing cent identities", async () => {
  const text = [
    "Account: SecretSender", "Tip history",
    tip("reference123", "Aria…", "$7.11", "Dec 2, 9:56 PM"),
    tip("reference456", "masked name...", "$0.5", "Wed Dec 2, 2026, 9:53 PM"),
    tip("reference789", "@Kári", "USD 8.02")
  ].join("\n");
  const expected = await batch(text);
  const rows = await historyBatch(text);
  assert.deepEqual(rows, [
    { ...expected[0], recipient: "Aria…", tipDate: "Dec 2, 9:56 PM" },
    { ...expected[1], recipient: "masked name...", tipDate: "Wed Dec 2, 2026, 9:53 PM" },
    { ...expected[2], recipient: "@Kári" }
  ]);
  assert.doesNotMatch(JSON.stringify(rows), /SecretSender|reference|account|history/i);
});

test("plain rank and rich profile labels match without collecting links or hidden identifiers", async () => {
  const rank = "![diamond](https://static.raincdn.com/cdn/max-w-48/rewards/ranks/diamond.svg)";
  const text = tip("fixtureA", rank + "\n" + linked("Pri..."), "$7.11Dec 25, 9:05 PM") +
    tip("fixtureB", linked("Nova"), "$1", "2 Dec, 3:25 AM");
  const plain = text.replace(rank, "diamond").replace(linked("Pri..."), "Pri...").replace(linked("Nova"), "Nova");
  const rows = await historyBatch(text);
  assert.deepEqual(rows, await historyBatch(plain));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].recipient, "Pri...");
  assert.equal(rows[0].tipDate, "Dec 25, 9:05 PM");
  assert.equal(rows[1].recipient, "Nova");
  assert.equal(rows[1].tipDate, "2 Dec, 3:25 AM");
  assert.doesNotMatch(JSON.stringify(rows), /private-id|diamond|raincdn|player|fixture|https/i);
});

test("same transaction in two copies fills missing details but never adds or changes money twice", async () => {
  const original = tip("Demo111", "Loki", "$2");
  const again = tip("Demo111", linked("Loki"), "$2.00", "Jan 14, 3:40 AM");
  assert.deepEqual(await historyBatch(original + "\n" + again), await historyBatch(again));
  await assert.rejects(historyBatch(original + "\n" + again.replace("$2.00", "$2.01")), /different amounts/);
  await assert.rejects(historyBatch(original + "\n" + again.replace("$2.00", "$2.001")), /amount/);
});

test("a missing date does not inherit another tip's date or unrelated clipboard text", async () => {
  const before = tip("earlier001", "Rio", "$3.50");
  const prose = "Other Notes: SecretSender\nDec 14, 11:25 PM";
  const after = tip("later001", "Rúna", "$12.31", "Jan 14, 3:40 AM private text");
  const rows = await historyBatch([before, prose, after].join("\n"));
  assert.equal(rows[0].tipDate, undefined);
  assert.equal(rows[1].tipDate, "Jan 14, 3:40 AM");
  assert.doesNotMatch(JSON.stringify(rows), /Notes|SecretSender|private text|Dec 14/);
});

test("malformed sender and unsafe profile labels do not leak into history", async () => {
  for (const name of ["from SecretSender to Alex", "SecretSender\nOtherPlayer", "demo123",
    linked(""), linked("https://example.com"), linked("demo123"), linked("<img onerror=alert>"),
    linked("SecretSender") + " " + linked("Nova"), "from " + linked("SecretSender") + " to Nova",
    linked("SecretSender") + " to Nova", linked("SecretSender") + " Nova"]) {
    const row = tip("demo123", name, "$4.20");
    assert.deepEqual(await historyBatch(row), await batch(row));
  }
});

test("a name can start with a rank word without losing it", async () => {
  for (const label of ["Ruby Lee", "Gold Star", "to " + linked("Gold Star")]) {
    const [row] = await historyBatch(tip("demo123", label, "$2.99"));
    assert.equal(row.recipient, label.startsWith("to ") ? "Gold Star" : label);
  }
});

test("date text preserves displayed precision, relative dates and time zones", async () => {
  for (const stamp of ["Dec 25, 9:05 PM", "Wed, December 2, 2026 at 9:56 PM", "2 Dec, 21:06",
    "Mon 1 Dec", "12.12.2026, 09:15:44", "Today, 11:25 AM", "Yesterday 22:36 UTC",
    "Jun 16, 2026 08:00 GMT+1", "2026-12-26T08:30:45Z", "Feb 29, 10:22 AM"]) {
    const rows = await historyBatch(tip("Demo500", "Aria", "$7.11", stamp));
    assert.equal(rows[0].tipDate, stamp, stamp);
  }
  for (const bad of ["Feb 30, 10:10 AM", "31 Apr, 9:08 PM", "Dec 2, 27:46", "Feb 29, 2025, 9:00 PM",
    "Feb 14, 13:59 AM", "Tomorrow", "Septemberish 9, 9:00 AM"]) {
    const rows = await historyBatch(tip("Demo500", "Aria", "$7.11", bad));
    assert.equal(rows[0].tipDate, undefined, bad);
    assert.equal(rows[0].amount, "7.11");
  }
});

test("failed, pending and incoming tips never appear", async () => {
  const failed = tip("Demo543", "Private", "$7.11", "Dec 2, 9:56 PM");
  assert.deepEqual(await historyBatch([failed.replace("Complete", "Failed"), failed.replace("Complete", "Pending"),
    failed.replace("Tip Sent", "Tip Received")].join("\n")), []);
});
