export type OracleParameterValidation = "valid" | "invalid";

export function getOracleParameterValidation(
  parameter: string,
  value: string,
): OracleParameterValidation | null {
  const normalizedParameter = parameter.trim().toUpperCase();
  const normalizedValue = value.trim().toUpperCase();

  switch (normalizedParameter) {
    case "NLS_CHARACTERSET":
      return normalizedValue === "WE8ISO8859P15" ||
        normalizedValue === "WE8ISO8859P1"
        ? "valid"
        : "invalid";
    case "NLS_DATE_LANGUAGE":
    case "NLS_LANGUAGE":
      return normalizedValue === "AMERICAN" ? "valid" : "invalid";
    case "NLS_NCHAR_CHARACTERSET":
      return normalizedValue === "UTF8" ? "valid" : "invalid";
    case "NLS_NUMERIC_CHARACTERS":
      return normalizedValue === ".," ? "valid" : "invalid";
    case "NLS_TERRITORY":
      return normalizedValue === "AMERICA" ? "valid" : "invalid";
    case "NLS_RDBMS_VERSION":
      return normalizedValue.startsWith("19.") ? "valid" : "invalid";
    case "OPTIMIZER_MODE":
      return normalizedValue === "ALL_ROWS" ? "valid" : "invalid";
    case "LOG_MODE":
      return normalizedValue === "NOARCHIVELOG" ? "valid" : "invalid";
    case "FILESYSTEMIO_OPTIONS":
      return normalizedValue === "SETALL" ? "valid" : "invalid";
    case "DISK_ASYNCH_IO":
      return normalizedValue === "TRUE" ? "valid" : "invalid";
    default:
      return null;
  }
}
