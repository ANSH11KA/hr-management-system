// CSV for reports: quoting, formula injection, numbers, BOM.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { csvValue, toCsv } from "../src/shared/utils/csv.js";

describe("csvValue", () => {
  test("plain text and numbers as they are", () => {
    assert.equal(csvValue("Asha"), "Asha");
    assert.equal(csvValue(12.5), "12.5");
    assert.equal(csvValue(-3), "-3");
    assert.equal(csvValue(0), "0");
  });

  test("empty for null, undefined and non-finite numbers", () => {
    assert.equal(csvValue(null), "");
    assert.equal(csvValue(undefined), "");
    assert.equal(csvValue(Number.NaN), "");
  });

  test("quotes commas, quotes and line breaks", () => {
    assert.equal(csvValue("Sales, North"), '"Sales, North"');
    assert.equal(csvValue('The "A" team'), '"The ""A"" team"');
    assert.equal(csvValue("two\nlines"), '"two\nlines"');
  });

  test("text a spreadsheet would run as a formula is neutralised", () => {
    assert.equal(csvValue("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
    assert.equal(csvValue("+91 98"), "'+91 98");
    assert.equal(csvValue("-5"), "'-5");
    assert.equal(csvValue("@SUM(A1)"), "'@SUM(A1)");
  });
});

describe("toCsv", () => {
  test("BOM, header row, CRLF line ends", () => {
    assert.equal(toCsv(["A", "B"], [[1, "x"], ["y, z", null]]), '﻿A,B\r\n1,x\r\n"y, z",\r\n');
  });
});
