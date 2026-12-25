import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleSheet } from "../src/features/preparation/sampleSheet.js";
import {
  isSessionId,
  normalizeShelf,
  parseQuantity,
  parseSheet,
} from "../src/validation.js";

test("restores only canonical UUID v4 session keys", () => {
  const id = "7d6839f6-d350-4182-91c4-3d4dd27086f3";
  assert.ok(isSessionId(id));
  for (const bad of [
    null,
    "",
    "invalid",
    id.toUpperCase(),
    id.replace("-4182", "-1182"),
    id.replace("-91c4", "-71c4"),
  ]) {
    assert.equal(isSessionId(bad), false);
  }
});

test("accepts one row and preserves leading zeroes in the SKU", () => {
  assert.deepEqual(parseSheet(" 0012 \t 00000 "), {
    rows: [{ sku: "0012", expected: 0 }],
    issues: [],
  });
});

test("accepts fifty ordered rows, CRLF, a final newline and the upper quantity limit", () => {
  const input = Array.from({ length: 50 }, (_, i) => "sku-" + i + "\t99999");
  const result = parseSheet(input.join("\r\n") + "\r\n");
  assert.deepEqual(result.issues, []);
  assert.equal(result.rows.length, 50);
  assert.deepEqual(result.rows[49], { sku: "SKU-49", expected: 99999 });
});

test("rejects an empty sheet or 51 rows and never previews a truncated sheet", () => {
  for (const sheet of ["", Array(51).fill("PEN\t1").join("\n")]) {
    const { rows, issues } = parseSheet(sheet);
    assert.deepEqual(rows, []);
    assert.equal(issues[0].field, "rows");
  }

  const boundary = "PEN\t1".padEnd(16384);
  assert.equal(parseSheet(boundary).issues.length, 0);
  const overLimit = parseSheet(boundary + " ");
  assert.deepEqual(overLimit.rows, []);
  assert.match(overLimit.issues[0].message, /16,384/u);
});

test("flags blank lines, headers and malformed columns at one-based positions", () => {
  const input = "SKU\tExpected\rPEN\t1\r\rPAD 4\rTAPE\t2\t3\r\r";
  const { issues, rows } = parseSheet(input);
  assert.equal(rows.length, 6);
  assert.deepEqual(
    issues.map(({ row }) => row),
    [1, 3, 4, 5, 6],
  );
  assert.match(issues[0].message, /header/u);
  assert.deepEqual(rows[1], { sku: "PEN", expected: 1 });
});

test("detects duplicate SKUs after trimming and folding ASCII case", () => {
  const { issues, rows } = parseSheet("  pen.Blue_1-a \t10\nPEN.BLUE_1-A\t4");
  assert.deepEqual(rows[0], { sku: "PEN.BLUE_1-A", expected: 10 });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, "sku");
  assert.equal(issues[0].row, 2);
  assert.match(issues[0].message, /row 1/u);
});

test("enforces the ASCII SKU format before case conversion and identifies both bad cells", () => {
  const valid = "A".repeat(32);
  assert.equal(parseSheet(valid + "\t0").issues.length, 0);
  for (const sku of ["", "a".repeat(33), "_A", "X X", "ß", "A\u0001B", "A/B"]) {
    const { issues } = parseSheet(sku + "\t-1");
    assert.deepEqual(
      issues.map(({ row, field }) => [row, field]),
      [
        [1, "sku"],
        [1, "expected"],
      ],
    );
  }
});

test("measures trimmed shelf labels in code points and rejects embedded controls", () => {
  const limit = "📦".repeat(80);
  assert.equal(normalizeShelf(" Stationery shelf A "), "Stationery shelf A");
  assert.equal(normalizeShelf(limit), limit);
  for (const bad of [
    null,
    "",
    "   ",
    limit + "B",
    "A\u0000B",
    "A\tB",
    "A\u007fB",
    "A\u0085B",
    "A\u009fB",
  ]) {
    assert.equal(normalizeShelf(bad), null);
  }
});

test("keeps an empty or cleared draft distinct from a recorded zero", () => {
  assert.equal(parseQuantity(""), null);
  assert.equal(parseQuantity("  "), null);
  assert.equal(parseQuantity("0"), 0);
  assert.equal(parseQuantity(" 00000 "), 0);
  assert.equal(parseQuantity("0012"), 12);
  assert.equal(parseQuantity("99999"), 99999);
});

test("rejects non-text, signs, decimals, exponents, non-ASCII and oversized drafts", () => {
  for (const bad of [
    0,
    null,
    false,
    "1.0",
    "1e2",
    "+1",
    "-1",
    "1 2",
    "１２",
    "100000",
    "000000",
  ]) {
    assert.equal(parseQuantity(bad), null);
  }
});

test("loads the planned five-row baseline without observations", () => {
  assert.equal(normalizeShelf(sampleSheet.shelf), "Stationery shelf A");
  assert.deepEqual(parseSheet(sampleSheet.text), {
    rows: [
      { sku: "PEN-BLUE", expected: 12 },
      { sku: "PEN-BLACK", expected: 8 },
      { sku: "PAD-A5", expected: 6 },
      { sku: "TAPE", expected: 5 },
      { sku: "CLIP-BOX", expected: 0 },
    ],
    issues: [],
  });
});
