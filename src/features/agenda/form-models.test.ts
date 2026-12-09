import { describe, expect, it } from "vitest";
import {
  findOverlapping,
  formatDateTime,
  intersectionInterval,
  intervalsOverlap,
  isValidCnpj,
  isValidCpf,
  maskCep,
  maskDocument,
  maskPhone,
  onlyDigits,
  overlappingMap,
} from "./form-models";

describe("agenda form-models", () => {
  it("keeps only digits", () => {
    expect(onlyDigits("(11) 9 9999-0000")).toBe("11999990000");
  });

  it("masks documents by person type", () => {
    expect(maskDocument("11144477735", "fisica")).toBe("111.444.777-35");
    expect(maskDocument("11222333000181", "juridica")).toBe("11.222.333/0001-81");
    expect(maskDocument("abc123", "outros")).toBe("abc123");
  });

  it("validates CPF and CNPJ check digits", () => {
    expect(isValidCpf("111.444.777-35")).toBe(true);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCpf("123")).toBe(false);
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
  });

  it("masks CEP and phone progressively", () => {
    expect(maskCep("01310100")).toBe("01310-100");
    expect(maskPhone("11999990000")).toBe("(11) 99999-0000");
    expect(maskPhone("119999")).toBe("(11) 9999");
  });

  it("detects concurrent (overlapping) appointments", () => {
    const professional = {
      id: 1,
      startsAt: "2026-12-09T12:09:00",
      endsAt: "2026-12-09T13:09:00",
    };
    const personal = {
      id: 2,
      startsAt: "2026-12-09T12:15",
      endsAt: "2026-12-09T13:15",
    };
    const touching = {
      id: 3,
      startsAt: "2026-12-09T13:15:00",
      endsAt: "2026-12-09T14:00:00",
    };

    expect(intervalsOverlap(professional, personal)).toBe(true);
    expect(intervalsOverlap(professional, touching)).toBe(false);
    expect(
      findOverlapping(personal, [professional, touching]).map((a) => a.id),
    ).toEqual([1]);

    const map = overlappingMap([professional, personal, touching]);
    expect([...map.keys()].sort()).toEqual([1, 2]);
    expect(map.get(1)?.map((a) => a.id)).toEqual([2]);

    expect(intersectionInterval(professional, personal)).toEqual({
      startsAt: "2026-12-09T12:15",
      endsAt: "2026-12-09T13:09:00",
    });
    expect(intersectionInterval(professional, touching)).toBeNull();
  });

  it("formats ISO datetimes for display", () => {
    expect(formatDateTime("2026-12-09T08:30:00")).toBe("09/12/2026 08:30");
    expect(formatDateTime("2026-12-09")).toBe("09/12/2026");
  });
});
