"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
require("../assets/rainbet-tips.js");
const { parse, batch } = globalThis.RainbetTips;
const tip = (id, amount = "$10.00", name = "demo...") => ["Complete", id, "Tip Sent", name, amount].join("\n");

test("a multi-line Rainbet paste counts 13 tips exactly even without the last timestamp", () => {
  const amounts = [10, 16, 8, 15, 15, 54, 50, 50, 20, 50, 25, 50, 50];
  const text = amounts.map((dollars, i) => tip("SampleID" + i, "$" + dollars + ".00")).join("\n\nDec 2, 9:56 PM\n");
  const rows = parse(text);
  assert.equal(rows.length, 13);
  assert.equal(rows.reduce((sum, r) => sum + Number(r.amount.replace(".", "")), 0), 41300);
  assert.deepEqual(rows.at(-1), { id: "SampleID12", amount: "50.00" });
});

test("clipboard formatting can change without changing the 13 tip identities or their total", async () => {
  const prices = [10, 16, 8, 15, 15, 54, 50, 50, 20, 50, 25, 50, 50];
  const raw = prices.map((dollars, i) => tip("FixtureRef" + i, "$" + dollars + ".00"));
  const original = raw.join("\n\nDec 2, 9:56 PM\n");
  const clipboard = raw.map((row, i) => {
    const copy = row.replace("Complete", "✓ Complete\u200b").replace("FixtureRef", "Fixt\u00adureRef")
      .replace("Tip Sent", "\ufffc\tTip\u00a0Sent").replace("demo...\n$", "demo ...\u200e$ \u2066")
      .replace(".00", "\r\n.\r\n00\u2069");
    return copy + (i === 12 ? "" : i % 2 ? "\n2 Dec, 9:56 PM" : "\nWed Dec 2, 9:56 PM");
  }).join("\r\n");
  const expected = await batch(original);
  assert.equal(expected.length, 13);
  assert.deepEqual(await batch(clipboard), expected);
  assert.deepEqual(await batch(original + "\n" + clipboard), expected);
  assert.equal(expected.reduce((sum, r) => sum + Number(r.amount.replace(".", "")), 0), 41300);
});

test("display names, copied icons and USD formatting tolerate common browser variants", () => {
  for (const body of ["demo ... $10.00", "masked name…$10.00", "demo… \\$10.00", "demo… USD 10.00",
    "demo... 10 USD", "demo... $10.00Dec 2, 9:56 PM", "demo… $10 .00", "demo... $10. 00", "demo... $10.00 Sun 2 Dec",
    "demo... US$10.00", "demo... $ \u200e10.00\u200f"]) {
    assert.deepEqual(parse("Complete\tAbcd123\tCopy\tTip Sent\t" + body), [{ id: "Abcd123", amount: "10.00" }], body);
  }
});

test("a failed paste identifies the row and field privately and never takes another row's value", () => {
  const before = tip("Before123") + "\n\nDec 2, 9:56 PM\n";
  const after = "\n" + tip("After123");
  for (const [broken, detail] of [[tip("bad/id"), /transaction ID/], [tip("User123","$1.00 CAD"), /ambiguous/],
    [tip("User123", "$1 234.56"), /ambiguous/], [tip("User123", "Total $88.00"), /missing/],
    [tip("User123", "$1.2.3"), /USD amount/], [tip("User123",""),/missing/]]) {
    assert.throws(() => parse(before + broken + after), error => {
      assert.match(error.message, /completed tip 2 \(line 8\)/);
      assert.match(error.message, detail);
      assert.match(error.message, /Nothing added/);
      assert.doesNotMatch(error.message, /demo|User123|Before123|After123|bad\/id/);
      return true;
    });
  }
});

test("tabs, blanks, CRLFs, ellipses and whitespace around a dollar sign work", () => {
  const text = "  Complete\tRef_z-12\tTip  Sent\tUser…\t$ \u00a01,234.56 \r\n\r\nDec 2, 10:05 PM\r\n" +
    " Completed  Demo123  Tip Sent user123   $0.01 \n" + tip("Demo124", "$55") + "\n" + tip("Demo125", "$2.5");
  assert.deepEqual(parse(text), [
    { id: "Ref_z-12", amount: "1234.56" }, { id: "Demo123", amount: "0.01" },
    { id: "Demo124", amount: "55.00" }, { id: "Demo125", amount: "2.50" }
  ]);
});

test("no money is inferred from unrelated amounts, totals or incoming or unsuccessful tips", async () => {
  const text = ["History", "Pending", "Failed", "Incomplete", "Not Complete", "Reversed", "Processing"]
    .map(state => tip("NotSent").replace("Complete", state)).concat(
      tip("In123").replace("Sent", "Received"), tip("Other").replace("Tip Sent", "Deposit"),
      "Total $999.00", "Balance $222.00"
    ).join("\n");
  assert.deepEqual(parse(""), []);
  assert.deepEqual(await batch(text), []);
  assert.deepEqual(parse(text + "\n" + tip("Out123", "$2.32")), [{ id: "Out123", amount: "2.32" }]);
});

test("IDs are unique and case-sensitive, with no recipient, date or raw ID in the outgoing batch", async () => {
  const ids = ["Id_345", "ID_345"];
  const text = [tip(ids[0]), tip(ids[0], "$10"), tip(ids[1])].join("\n");
  assert.deepEqual(await batch(text), ids.map(id => ({ id: createHash("sha256").update(id).digest("hex"), amount: "10.00" })));
  await assert.rejects(batch(text + "\n" + tip(ids[0], "$9.99")), /different amounts/);
});

test("linked rank and profile, hyphenated IDs and dates glued to dollars import once in both copy formats", async () => {
  const rank="[platinum](https://static.raincdn.com/cdn/max-w-48/rewards/ranks/platinum.svg)";
  const player="[test...](https://rainbet.com/transactions?type=other&p=2&modal=user&user=SYNTHETIC123)";
  const rich = tip("AAAA-TEST-1111","$500.00Jan 14, 3:40 AM",rank+"\n"+player) + "\n" +
    tip("BBBB-TEST-2222","$100.00Jan 14, 3:25 AM",rank+"\n"+player);
  const plain = rich.replaceAll(rank,"platinum").replaceAll(player,"test...").replaceAll(".00Jan",".00 Jan");
  const expected = [{id:"AAAA-TEST-1111",amount:"500.00"},{id:"BBBB-TEST-2222",amount:"100.00"}];
  assert.deepEqual(parse(rich), expected);
  assert.deepEqual(parse(rich.replaceAll(rank,"!"+rank).replace("AM\nComplete","AMComplete")), expected);
  assert.deepEqual(parse(plain+"\r\n"+rich),expected);
  assert.deepEqual(await batch(plain),await batch(rich));
  assert.doesNotMatch(JSON.stringify(await batch(rich)), /rainbet|platinum|SYNTHETIC|TEST|test\.\.\./);
  assert.throws(()=>parse(rich.replace("$500.00Jan","Jan")), /completed tip 1/);
  assert.throws(()=>parse(rich.replace("$100.00Jan","$100.009Jan")), /completed tip 2/);
  assert.deepEqual(parse(rich.replaceAll("Tip Sent","Tip Received")),[]);
});

test("a broken completed tip blocks the whole batch, without exposing transaction details", async () => {
  const invalid = ["$0.00", "-$1", "10", "€3", "$2.000", "$2e3", "$1,22.00", "$1 234.56", "$1.00 CAD", "$100,000,000.01", "$3.50xyz", "Total $30", ""];
  const malformed = invalid.map(value => tip("brokenDemo", value)).concat(
    tip("bad/id"), tip(""), tip("brokenDemo", "$20", ""), tip("brokenDemo", "$20", "Total")
  );
  for (const broken of malformed) {
    await assert.rejects(batch(tip("good1") + "\n" + broken + "\n" + tip("good2")), error => {
      assert.match(error.message, /completed tip/);
      assert.doesNotMatch(error.message, /brokenDemo|good1|good2/);
      return true;
    });
  }
});

test("paste limits count unique IDs and bound total work", () => {
  const atLimit = Array.from({ length: 1000 }, (_, i) => tip("Test" + i)).join("\n");
  assert.equal(parse(atLimit + "\n" + tip("Test1")).length, 1000);
  assert.throws(() => parse(atLimit + "\n" + tip("Extra")), /1,000/);
  assert.throws(() => parse(" ".repeat(400001)), /too long/);
});
