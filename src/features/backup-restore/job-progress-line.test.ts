import { describe, expect, it } from "vitest";
import { extractJobProgressLine } from "./job-progress-line";

describe("extractJobProgressLine", () => {
  it("returns the last classic import table line without the row counter", () => {
    const output = [
      ". . importing table                \"ABREVIARENNER\"          0 rows imported",
      ". . importing table                \"CAIXA_MOVTO\"",
      ". . importing table               \"NFE_HISTORICOXML\"    512 rows imported",
    ].join("\n");

    expect(extractJobProgressLine(output)).toBe(
      '. importing table "NFE_HISTORICOXML"',
    );
  });

  it("uses an in-progress last line even without a trailing newline", () => {
    const output =
      'Import started\n. . importing table               "NFE_HISTORICOXML"';

    expect(extractJobProgressLine(output)).toBe(
      '. importing table "NFE_HISTORICOXML"',
    );
  });

  it("supports classic export table lines with aligned unquoted names", () => {
    const output = [
      ". . exporting table                  ABREVIARENNER          0 rows exported",
      ". . exporting table               CTB_MOVIMENTO        512 rows exported",
    ].join("\n");
    expect(extractJobProgressLine(output)).toBe(
      '. exporting table "CTB_MOVIMENTO"',
    );
    expect(
      extractJobProgressLine(". exporting table CLIENTES 10 rows exported"),
    ).toBe('. exporting table "CLIENTES"');
  });

  it("supports Data Pump exported/imported table lines", () => {
    const exported = [
      "Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA",
      '. . exported "SIAC"."CTB_MOVIMENTO"                 12.5 KB     512 rows',
    ].join("\n");
    expect(extractJobProgressLine(exported)).toBe(
      '. exporting table "SIAC"."CTB_MOVIMENTO"',
    );

    const imported =
      '. . imported "SIAC"."NFE_HISTORICOXML"              1.2 MB    2048 rows';
    expect(extractJobProgressLine(imported)).toBe(
      '. importing table "SIAC"."NFE_HISTORICOXML"',
    );
  });

  it("falls back to the last non-empty single-line output", () => {
    const output =
      "Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA\r\n\r\n";
    expect(extractJobProgressLine(output)).toBe(
      "Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA",
    );
  });

  it("returns null when there is no captured output", () => {
    expect(extractJobProgressLine(null)).toBeNull();
    expect(extractJobProgressLine(undefined)).toBeNull();
    expect(extractJobProgressLine("   \n\t\n")).toBeNull();
  });
});
