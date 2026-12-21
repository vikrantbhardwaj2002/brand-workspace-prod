import { test } from "node:test";
import assert from "node:assert/strict";
import { cpv, deliverableOf, parseAmount, parsePastedQuote, quoteTotals } from "../../shared/quote.js";

test("Paste from sheet reads the First Cost cells and skips totals", () => {
  const one = parsePastedQuote('"D - 80K\nyt - shorts - 30k\ninsta - 50k\n(1.6L)"');
  assert.deepEqual(one.rows.map((r) => [r.deliverable, r.cost]), [["YT dedicated", 80000], ["YT Shorts", 30000], ["Insta reel", 50000]]);
  assert.deepEqual(one.skipped, ["(1.6L)"]);

  const two = parsePastedQuote("d- 200000\nin - 165000\nshorts - 110000\n");
  assert.deepEqual(two.rows.map((r) => [r.deliverable, r.cost]), [["YT dedicated", 200000], ["YT integrated", 165000], ["YT Shorts", 110000]]);
});

test("Unknown names are kept for Other; amounts understand K, L and Cr", () => {
  const { rows } = parsePastedQuote("podcast - 1.5L");
  assert.deepEqual(rows, [{ name: "podcast", deliverable: null, cost: 150000 }]);
  assert.equal(deliverableOf("IG story"), "Insta story");
  assert.equal(parseAmount("2,00,000"), 200000);
  assert.equal(parseAmount("₹1.2 Cr"), 12000000);
  assert.equal(parseAmount("abc"), null);
});

test("CPV = cost ÷ views, blank without views; totals only when every line has views", () => {
  assert.equal(Math.round(cpv(80000, 85000) * 100) / 100, 0.94);
  assert.equal(cpv(80000, ""), null);
  assert.equal(cpv(80000, 0), null);
  assert.deepEqual(quoteTotals([{ cost: 80000, views: 80000 }, { cost: 20000, views: 120000 }]), { cost: 100000, views: 200000, cpv: 0.5 });
  assert.equal(quoteTotals([{ cost: 80000, views: 80000 }, { cost: 20000, views: null }]).cpv, null);
});
