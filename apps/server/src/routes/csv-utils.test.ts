import { describe, expect, it } from "vitest";
import { csvCell, parseCsv, stripFormulaGuard } from "./csv-utils.js";

describe("csv-utils", () => {
  it("guards formula-like cells and strips guard on round-trip", () => {
    const guarded = csvCell("=SUM(A1:A2)");
    expect(guarded).toBe(`"'=SUM(A1:A2)"`);
    expect(stripFormulaGuard("'=SUM(A1:A2)")).toBe("=SUM(A1:A2)");
    expect(stripFormulaGuard("'normal")).toBe("'normal");
  });

  it("parses RFC-4180 CSV with BOM, quotes, commas, and embedded newlines", () => {
    const input =
      '\uFEFF"record_kind","child","details","note"\r\n' +
      '"log","Nadia","{""temperatureC"":38.4,""symptoms"":[""fever""]}","Line 1\nLine 2"\r\n' +
      '"growth","Nadia","{}","\'+check"\r\n';
    const rows = parseCsv(input);
    expect(rows).toEqual([
      ["record_kind", "child", "details", "note"],
      [
        "log",
        "Nadia",
        '{"temperatureC":38.4,"symptoms":["fever"]}',
        "Line 1\nLine 2",
      ],
      ["growth", "Nadia", "{}", "+check"],
    ]);
  });
});
