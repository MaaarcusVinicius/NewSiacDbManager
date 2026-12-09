/**
 * Helpers puros do formulário do módulo Agenda (TASK-006).
 * Regras limitadas às comprovadas na origem (`02-functional-analysis.md`):
 * máscaras por tipo de pessoa, só-dígitos p/ contato e aviso (não bloqueio)
 * em CPF/CNPJ inválido.
 */

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Máscara progressiva de documento conforme o tipo de pessoa da origem. */
export function maskDocument(value: string, personType: "juridica" | "fisica" | "outros"): string {
  const digits = onlyDigits(value);
  if (personType === "outros") {
    return value;
  }
  if (personType === "juridica") {
    const d = digits.slice(0, 14);
    const parts = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8, 12), d.slice(12, 14)];
    let result = parts[0] ?? "";
    if (d.length > 2) result += `.${parts[1]}`;
    if (d.length > 5) result += `.${parts[2]}`;
    if (d.length > 8) result += `/${parts[3]}`;
    if (d.length > 12) result += `-${parts[4]}`;
    return result;
  }
  const d = digits.slice(0, 11);
  let result = d.slice(0, 3);
  if (d.length > 3) result += `.${d.slice(3, 6)}`;
  if (d.length > 6) result += `.${d.slice(6, 9)}`;
  if (d.length > 9) result += `-${d.slice(9, 11)}`;
  return result;
}

export function maskCep(value: string): string {
  const d = onlyDigits(value).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export function maskPhone(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length === 0) return "";
  let result = `(${d.slice(0, 2)}`;
  if (d.length > 2) result += `) ${d.slice(2, 7)}`;
  if (d.length > 7) result += `-${d.slice(7)}`;
  return result;
}

function checkDigit(digits: string, weights: number[]): number {
  const sum = weights.reduce((acc, weight, index) => {
    const digit = Number(digits[index] ?? "0");
    return acc + digit * weight;
  }, 0);
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

function allSameDigit(digits: string): boolean {
  return /^(\d)\1+$/.test(digits);
}

/** Dígitos verificadores de CPF (algoritmo oficial). Aviso apenas — não bloqueia salvar. */
export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || allSameDigit(d)) {
    return false;
  }
  const first = checkDigit(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(d[9]) === first && Number(d[10]) === second;
}

/** Dígitos verificadores de CNPJ (algoritmo oficial). Aviso apenas — não bloqueia salvar. */
export function isValidCnpj(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 14 || allSameDigit(d)) {
    return false;
  }
  const first = checkDigit(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(d[12]) === first && Number(d[13]) === second;
}

/** Formata um datetime ISO (`2026-12-09T08:30:00`) p/ exibição `09/12/2026 08:30`. */
export function formatDateTime(value: string): string {
  const [datePart, timePart] = value.split("T");
  if (!datePart) {
    return value;
  }
  const [year, month, day] = datePart.split("-");
  const time = timePart ? timePart.slice(0, 5) : "";
  return time ? `${day}/${month}/${year} ${time}` : `${day}/${month}/${year}`;
}
