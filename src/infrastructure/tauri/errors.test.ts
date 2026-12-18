import { describe, expect, it } from "vitest";
import { formatIpcErrorDetails, normalizeIpcError } from "./errors";

describe("normalizeIpcError", () => {
  it("maps a database error code to a safe user message", () => {
    const message = normalizeIpcError({
      code: "DATABASE_UNAVAILABLE",
      message: "sqlite internal path C:\\private\\database.sqlite",
    });

    expect(message).toBe("A base local não está disponível. Tente novamente.");
    expect(message).not.toContain("private");
  });

  it("maps Oracle errors without exposing database or credential details", () => {
    const message = normalizeIpcError({
      code: "ORACLE_UNAVAILABLE",
      message: "ORA-01017 on private-host with a secret value",
    });

    expect(message).toBe(
      "Não foi possível conectar ao Oracle. Confira os dados e tente novamente.",
    );
    expect(message).not.toContain("private-host");
    expect(message).not.toContain("secret value");
  });

  it("explains a wrong Agenda password without mentioning the backend", () => {
    const message = normalizeIpcError({
      code: "AGENDA_INVALID_PASSWORD",
      message: "verify_agenda_password backend detail",
    });

    expect(message).toContain("Senha incorreta.");
    expect(message).toContain("Confira a senha da Agenda digitada");
    expect(message).toContain("não há recuperação pelo aplicativo");
    expect(message.toLowerCase()).not.toContain("backend");
    expect(message).not.toContain("verify_agenda_password");
  });

  it("maps linked company records to a safe deletion message", () => {
    expect(
      normalizeIpcError({ code: "COMPANY_OPS_COMPANY_HAS_DEPENDENTS" }),
    ).toBe(
      "A empresa ainda possui funcionários ou cadastros vinculados. Transfira esses registros para outra empresa antes de excluí-la.",
    );
  });

  it("maps DBA errors to safe messages", () => {
    expect(normalizeIpcError({ code: "DBA_ACTIVE_SESSIONS" })).toBe(
      "O usuário possui sessões ativas. Encerre-as antes de excluir.",
    );
    expect(
      normalizeIpcError({ code: "DBA_CANNOT_KILL_CURRENT_SESSION" }),
    ).toBe("Não é possível encerrar a sessão usada por este aplicativo.");
  });

  it("explains partial Oracle user creation without replacing the Oracle diagnostic", () => {
    const error = {
      code: "DBA_CREATE_USER_FAILED",
      oracleError: {
        code: "ORA-01031",
        message: "ORA-01031: insufficient privileges",
      },
      operationProgress: {
        completedSteps: 2,
        totalSteps: 5,
        currentStep: 3,
        outcomeUnknown: true,
        auditFailed: false,
      },
    };

    expect(normalizeIpcError(error)).toContain("etapa 3 de 5");
    expect(normalizeIpcError(error)).toContain(
      "Verifique o estado no Oracle antes de tentar novamente.",
    );
    expect(formatIpcErrorDetails("create_oracle_user", error)).toContain(
      "Código Oracle: ORA-01031\nMensagem original do Oracle:\nORA-01031: insufficient privileges",
    );
    expect(formatIpcErrorDetails("create_oracle_user", error)).toContain(
      "Etapas Oracle concluídas: 2 de 5",
    );
  });

  it("reports when audit failure prevented every Oracle statement", () => {
    expect(
      normalizeIpcError({
        code: "DBA_CREATE_USER_FAILED",
        operationProgress: {
          completedSteps: 0,
          totalSteps: 5,
          currentStep: null,
          outcomeUnknown: false,
          auditFailed: true,
        },
      }),
    ).toBe(
      "A auditoria não pôde ser registrada. Nenhuma instrução foi enviada ao Oracle.",
    );
  });

  it("maps Oracle information query failures to independent safe messages", () => {
    expect(
      normalizeIpcError({ code: "ORACLE_INSTANCE_QUERY_FAILED" }),
    ).toBe("Não foi possível consultar os dados da instância Oracle.");
    expect(
      normalizeIpcError({ code: "ORACLE_TABLESPACE_QUERY_FAILED" }),
    ).toBe("Não foi possível consultar os tablespaces Oracle.");
    expect(
      normalizeIpcError({ code: "ORACLE_DATAFILES_QUERY_FAILED" }),
    ).toBe("Não foi possível consultar os arquivos de dados Oracle.");
    expect(
      normalizeIpcError({ code: "ORACLE_PARAMETERS_QUERY_FAILED" }),
    ).toBe("Não foi possível consultar os parâmetros Oracle.");
  });

  it("keeps the operation summary concise when Oracle returns a diagnostic", () => {
    expect(
      normalizeIpcError({
        code: "ORACLE_TABLESPACE_QUERY_FAILED",
        oracleError: {
          code: "ORA-00942",
          message: "table or view does not exist",
        },
      }),
    ).toBe(
      "Não foi possível consultar os tablespaces Oracle.",
    );
  });

  it("shows the command and complete original Oracle diagnostic in details", () => {
    const oracleMessage =
      "ORA-01031: insufficient privileges\n  detail retained for diagnosis";

    expect(
      formatIpcErrorDetails("kill_oracle_session", {
        code: "DBA_KILL_SESSION_FAILED",
        oracleError: {
          code: "ORA-01031",
          message: oracleMessage,
        },
      }),
    ).toBe(
      `Comando: kill_oracle_session\nCódigo do backend: DBA_KILL_SESSION_FAILED\nCódigo Oracle: ORA-01031\nMensagem original do Oracle:\n${oracleMessage}`,
    );
  });

  it("shows safe backend messages in the details without exposing credentials", () => {
    expect(
      formatIpcErrorDetails("connect_oracle", {
        code: "ORACLE_UNAVAILABLE",
        message: "Connection failed; password=secret123 token:abc123",
      }),
    ).toBe(
      "Comando: connect_oracle\nCódigo do backend: ORACLE_UNAVAILABLE\nMensagem original do backend:\nConnection failed; password=[REDACTED] token:[REDACTED]",
    );
  });

  it("maps saved-connection errors without exposing secret details", () => {
    expect(
      normalizeIpcError({
        code: "SAVED_CONNECTION_UNREADABLE",
        message: "DPAPI failed for password plaintext",
      }),
    ).toBe(
      "A senha salva não pode ser lida neste perfil do Windows. Informe-a novamente e salve a conexão.",
    );
    expect(
      normalizeIpcError({
        code: "SAVED_ORACLE_UNAVAILABLE",
        message: "ORA-01017 password=plaintext",
      }),
    ).toBe(
      "Não foi possível conectar. A conexão salva foi mantida; confira os dados ou atualize a senha.",
    );
  });

  it("does not expose unknown backend error details", () => {
    const message = normalizeIpcError({
      code: "UNKNOWN_INTERNAL_FAILURE",
      message: "stack trace with private information",
    });

    expect(message).toBe(
      "Não foi possível concluir a operação. Consulte os logs locais.",
    );
    expect(message).not.toContain("stack trace");
  });
});
