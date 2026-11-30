import { test } from "node:test";
import assert from "node:assert/strict";
import { csvCell, toCsv } from "../src/utils/csv.js";

test("text that Excel would run as a formula is kept as text", () => {
  assert.equal(csvCell("=1+1"), `"'=1+1"`);
  assert.equal(csvCell("@SUM(A1)"), `"'@SUM(A1)"`);
  assert.equal(csvCell("+cmd|x"), `"'+cmd|x"`);
  assert.equal(csvCell("-2+3"), `"'-2+3"`);
});

test("numbers stay numbers, quotes are doubled, empty values are blank", () => {
  assert.equal(csvCell(-5.2), `"-5.2"`);
  assert.equal(csvCell("-5.2"), `"-5.2"`);
  assert.equal(csvCell(`say "hi", ok`), `"say ""hi"", ok"`);
  assert.equal(csvCell(null), `""`);
  assert.equal(csvCell(0), `"0"`);
});

test("a file has a header row and one line per row", () => {
  assert.equal(toCsv(["A", "B"], [[1, "x"]]), `\ufeff"A","B"\r\n"1","x"`);
});
