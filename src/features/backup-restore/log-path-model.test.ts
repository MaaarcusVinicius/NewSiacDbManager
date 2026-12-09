import { describe, expect, it } from "vitest";
import { deriveLogPathFromDumpPath } from "./log-path-model";

describe("deriveLogPathFromDumpPath", () => {
  it("mirrors a Windows dump path keeping the .log extension", () => {
    expect(deriveLogPathFromDumpPath(String.raw`D:\Backup\backup.dmp`)).toBe(
      String.raw`D:\Backup\backup.log`,
    );
  });

  it("normalizes uppercase and forward-slash dump extensions", () => {
    expect(deriveLogPathFromDumpPath("C:/backups/schema.DMP")).toBe("C:/backups/schema.log");
  });

  it("replaces only the last extension in the file name", () => {
    expect(deriveLogPathFromDumpPath(String.raw`C:\backups\my.backup.dmp`)).toBe(
      String.raw`C:\backups\my.backup.log`,
    );
  });

  it("appends .log when the dump file has no extension", () => {
    expect(deriveLogPathFromDumpPath(String.raw`C:\my.folder\schema`)).toBe(
      String.raw`C:\my.folder\schema.log`,
    );
  });

  it("supports bare file names without a directory", () => {
    expect(deriveLogPathFromDumpPath("schema.dmp")).toBe("schema.log");
  });

  it("returns a default log file name for a directory-only path", () => {
    expect(deriveLogPathFromDumpPath("D:\\Backup\\")).toBe(String.raw`D:\Backup\backup.log`);
  });

  it("returns an empty string for an empty dump path", () => {
    expect(deriveLogPathFromDumpPath("")).toBe("");
    expect(deriveLogPathFromDumpPath("   ")).toBe("");
  });
});
