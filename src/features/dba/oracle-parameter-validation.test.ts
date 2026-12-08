import { describe, expect, it } from "vitest";
import { getOracleParameterValidation } from "./oracle-parameter-validation";

describe("getOracleParameterValidation", () => {
  it.each([
    ["NLS_CHARACTERSET", "WE8ISO8859P15"],
    ["NLS_CHARACTERSET", "WE8ISO8859P1"],
    ["NLS_DATE_LANGUAGE", "AMERICAN"],
    ["NLS_NCHAR_CHARACTERSET", "UTF8"],
    ["NLS_NUMERIC_CHARACTERS", ".,"],
    ["NLS_LANGUAGE", "AMERICAN"],
    ["NLS_TERRITORY", "AMERICA"],
    ["NLS_RDBMS_VERSION", "19.0.0.0.0"],
    ["OPTIMIZER_MODE", "ALL_ROWS"],
    ["LOG_MODE", "NOARCHIVELOG"],
    ["FILESYSTEMIO_OPTIONS", "SETALL"],
    ["DISK_ASYNCH_IO", "TRUE"],
  ])("marks the expected setting %s=%s valid", (parameter, value) => {
    expect(getOracleParameterValidation(parameter, value)).toBe("valid");
  });

  it.each([
    ["NLS_CHARACTERSET", "AL32UTF8"],
    ["NLS_DATE_LANGUAGE", "FRENCH"],
    ["NLS_NCHAR_CHARACTERSET", "AL16UTF16"],
    ["NLS_NUMERIC_CHARACTERS", ",."],
    ["NLS_LANGUAGE", "FRENCH"],
    ["NLS_TERRITORY", "CANADA"],
    ["NLS_RDBMS_VERSION", "21.0.0.0.0"],
    ["OPTIMIZER_MODE", "FIRST_ROWS"],
    ["LOG_MODE", "ARCHIVELOG"],
    ["FILESYSTEMIO_OPTIONS", "ASYNCH"],
    ["DISK_ASYNCH_IO", "FALSE"],
  ])("marks a mismatched setting %s=%s invalid", (parameter, value) => {
    expect(getOracleParameterValidation(parameter, value)).toBe("invalid");
  });

  it("compares names and values without case or surrounding whitespace", () => {
    expect(
      getOracleParameterValidation(" disk_asynch_io ", " true "),
    ).toBe("valid");
  });

  it("leaves unvalidated parameters uncolored", () => {
    expect(getOracleParameterValidation("OPEN_CURSORS", "5000")).toBeNull();
  });
});
