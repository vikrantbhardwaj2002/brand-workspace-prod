import { test } from "node:test";
import assert from "node:assert/strict";
import { ageGroupOf, mainAgeGroup, normalizeTopCities, parsePastedPercents, topCitiesText } from "../../shared/audience.js";

test("Paste from sheet reads every style used in the Google Sheet", () => {
  const { rows, skipped } = parsePastedPercents("Pune - 29.8%\nNagpur - 11.9%\nPimpri-Chinchwad - 4.5%\nPune : 31%,\nNagpur 9.6%,\nPune: 24.2%");
  assert.deepEqual(rows.map((r) => [r.name, r.pct]), [
    ["Pune", 29.8], ["Nagpur", 11.9], ["Pimpri-Chinchwad", 4.5], ["Pune", 31], ["Nagpur", 9.6], ["Pune", 24.2],
  ]);
  assert.deepEqual(skipped, []);
});

test("Paste from sheet reads age groups, one per line or comma-separated", () => {
  const { rows } = parsePastedPercents("18-24: 22.6%, 25-34: 39.3%\n35-44 : 21.8%\n45-54: 8.8%");
  assert.deepEqual(rows.map((r) => [ageGroupOf(r.name), r.pct]), [["18-24", 22.6], ["25-34", 39.3], ["35-44", 21.8], ["45-54", 8.8]]);
  assert.equal(ageGroupOf("18 – 24"), "18-24");
  assert.equal(ageGroupOf("Pune"), null);
});

test("Lines without a number are skipped, not guessed", () => {
  const { rows, skipped } = parsePastedPercents("Pune - 26%\nTOTAL\n");
  assert.equal(rows.length, 1);
  assert.deepEqual(skipped, ["TOTAL"]);
});

test("Top cities are sorted biggest first; short texts for tables", () => {
  const cities = normalizeTopCities([{ city: "Mumbai", pct: 8.8 }, { city: "Pune", pct: 31 }]);
  assert.deepEqual(cities.map((c) => c.city), ["Pune", "Mumbai"]);
  assert.equal(topCitiesText(cities), "Pune 31% · Mumbai 8.8%");
  assert.equal(mainAgeGroup({ "18-24": 20.1, "25-34": 46.1 }), "25-34 (46.1%)");
  assert.equal(mainAgeGroup({}), "");
});
