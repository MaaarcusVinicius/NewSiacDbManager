export type OracleParameterValidationStatus = "valid" | "invalid";

export type OracleParameterValidation = OracleParameterValidationStatus;

export type OracleParameterValidationResult = {
  status: OracleParameterValidationStatus;
  expected: string;
};

type OracleParameterRule = {
  expected: string;
  matches: (normalizedValue: string) => boolean;
};

const ORACLE_PARAMETER_RULES: Record<string, OracleParameterRule> = {
  NLS_CHARACTERSET: {
    expected: "WE8ISO8859P15 ou WE8ISO8859P1",
    matches: (normalizedValue) =>
      normalizedValue === "WE8ISO8859P15" ||
      normalizedValue === "WE8ISO8859P1",
  },
  NLS_DATE_LANGUAGE: {
    expected: "AMERICAN",
    matches: (normalizedValue) => normalizedValue === "AMERICAN",
  },
  NLS_LANGUAGE: {
    expected: "AMERICAN",
    matches: (normalizedValue) => normalizedValue === "AMERICAN",
  },
  NLS_NCHAR_CHARACTERSET: {
    expected: "UTF8",
    matches: (normalizedValue) => normalizedValue === "UTF8",
  },
  NLS_NUMERIC_CHARACTERS: {
    expected: ".,",
    matches: (normalizedValue) => normalizedValue === ".,",
  },
  NLS_TERRITORY: {
    expected: "AMERICA",
    matches: (normalizedValue) => normalizedValue === "AMERICA",
  },
  NLS_RDBMS_VERSION: {
    expected: "19.x",
    matches: (normalizedValue) => normalizedValue.startsWith("19."),
  },
  OPTIMIZER_MODE: {
    expected: "ALL_ROWS",
    matches: (normalizedValue) => normalizedValue === "ALL_ROWS",
  },
  LOG_MODE: {
    expected: "NOARCHIVELOG",
    matches: (normalizedValue) => normalizedValue === "NOARCHIVELOG",
  },
  FILESYSTEMIO_OPTIONS: {
    expected: "SETALL",
    matches: (normalizedValue) => normalizedValue === "SETALL",
  },
  DISK_ASYNCH_IO: {
    expected: "TRUE",
    matches: (normalizedValue) => normalizedValue === "TRUE",
  },
};

export function getOracleParameterValidationResult(
  parameter: string,
  value: string,
): OracleParameterValidationResult | null {
  const normalizedParameter = parameter.trim().toUpperCase();
  const normalizedValue = value.trim().toUpperCase();
  const rule = ORACLE_PARAMETER_RULES[normalizedParameter];

  if (!rule) {
    return null;
  }

  return {
    status: rule.matches(normalizedValue) ? "valid" : "invalid",
    expected: rule.expected,
  };
}

export function getOracleParameterValidation(
  parameter: string,
  value: string,
): OracleParameterValidationStatus | null {
  return getOracleParameterValidationResult(parameter, value)?.status ?? null;
}
