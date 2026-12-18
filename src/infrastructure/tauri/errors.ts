interface IpcError {
  code?: unknown;
  oracleError?: unknown;
  operationProgress?: unknown;
  message?: unknown;
}

export interface OracleUserCreationProgress {
  completedSteps: number;
  totalSteps: number;
  currentStep: number | null;
  outcomeUnknown: boolean;
  auditFailed: boolean;
}

interface OracleDiagnostic {
  code?: unknown;
  message?: unknown;
}

interface FormattedOracleDiagnostic {
  code: string | null;
  message: string | null;
}

const SAFE_MESSAGES: Record<string, string> = {
  DATABASE_UNAVAILABLE: "A base local não está disponível. Tente novamente.",
  ORACLE_INVALID_CONNECTION: "Informe o usuário, a senha e o endereço Oracle.",
  ORACLE_UNAVAILABLE: "Não foi possível conectar ao Oracle. Confira os dados e tente novamente.",
  ORACLE_INVALID_COMPANY_ID:
    "Selecione uma empresa válida antes de consultar o movimento financeiro.",
  ORACLE_INVALID_FILTER:
    "Confira os filtros do movimento financeiro e tente novamente.",
  ORACLE_INVALID_PERIOD:
    "Confira o período informado: datas válidas, com início igual ou anterior ao fim.",
  ORACLE_FINANCIAL_WRITE_FAILED:
    "A alteração/exclusão financeira falhou no Oracle. Consulte os detalhes da falha e tente novamente.",
  ORACLE_FINANCIAL_CREDIT_DELETE_FAILED:
    "A exclusão de créditos financeiros falhou no Oracle. Consulte os detalhes da falha e tente novamente.",
  ORACLE_MOVEMENT_CLEANUP_FAILED:
    "A análise/limpeza da movimentação falhou no Oracle. Consulte os detalhes da falha e tente novamente.",
  ORACLE_MOVEMENT_CLEANUP_BUSY:
    "Já existe uma limpeza de tabelas em andamento. Aguarde a conclusão antes de iniciar outra.",
  COMPANY_OPS_NOT_CONNECTED:
    "Conecte-se ao Oracle antes de executar operações de empresa.",
  COMPANY_OPS_INVALID_COMPANY:
    "Selecione uma empresa válida antes de continuar.",
  COMPANY_OPS_INVALID_CNPJ:
    "Informe um CNPJ válido com 14 dígitos para a troca de empresa.",
  COMPANY_OPS_SAME_COMPANY:
    "A empresa de destino é igual à empresa selecionada. Selecione outra empresa.",
  COMPANY_OPS_INVALID_TRANSFER:
    "Selecione ao menos uma transferência (cadastros ou funcionários) para continuar.",
  COMPANY_OPS_ORIGIN_NOT_FOUND:
    "A empresa selecionada não foi encontrada na base. Atualize a lista e selecione-a novamente.",
  COMPANY_OPS_DESTINATION_NOT_FOUND:
    "A empresa de destino não foi encontrada na base. Atualize a lista de empresas.",
  COMPANY_OPS_DESTINATION_EXISTS:
    "Já existe uma empresa cadastrada com este CNPJ. A troca foi cancelada para não misturar os dados das duas empresas.",
  COMPANY_OPS_DEFAULT_REPLACEMENT_UNAVAILABLE:
    "Esta é a empresa padrão e não existe outra empresa para substituí-la. Cadastre outra empresa antes de excluí-la.",
  COMPANY_OPS_COMPANY_HAS_DEPENDENTS:
    "A empresa ainda possui funcionários ou cadastros vinculados. Transfira esses registros para outra empresa antes de excluí-la.",
  COMPANY_OPS_NO_TARGETS:
    "Nenhuma tabela foi localizada para esta operação no schema conectado. Nada foi alterado.",
  COMPANY_OPS_QUERY_FAILED:
    "A consulta da operação de empresa falhou no Oracle. Consulte os detalhes da falha e tente novamente.",
  COMPANY_OPS_WRITE_FAILED:
    "A operação de empresa falhou no Oracle e foi desfeita (rollback). Consulte os detalhes da falha e tente novamente.",
  ORACLE_NOT_CONNECTED: "Conecte-se ao Oracle antes de consultar produtos.",
  ORACLE_QUERY_FAILED: "A consulta somente leitura ao Oracle falhou. Consulte os logs locais.",
  DBA_NOT_CONNECTED: "Conecte-se ao Oracle antes de consultar usuários.",
  DBA_QUERY_FAILED: "Não foi possível consultar os usuários Oracle. Consulte os logs locais.",
  DBA_INVALID_USERNAME: "O identificador do usuário Oracle é inválido.",
  DBA_ACTIVE_SESSIONS: "O usuário possui sessões ativas. Encerre-as antes de excluir.",
  DBA_CANNOT_KILL_CURRENT_SESSION:
    "Não é possível encerrar a sessão usada por este aplicativo.",
  DBA_SESSION_NOT_FOUND:
    "A sessão selecionada não está mais ativa. Atualize a lista.",
  DBA_DROP_FAILED: "Não foi possível excluir o usuário Oracle. Consulte os logs locais.",
  DBA_CREATE_USER_FAILED:
    "Não foi possível concluir a criação do usuário Oracle. Confira os detalhes da operação.",
  DBA_CREATE_USER_TEMPLATE_INVALID:
    "O template de criação de usuário Oracle está inválido.",
  DBA_USER_ALREADY_EXISTS: "Este usuário já existe no Oracle.",
  DBA_KILL_SESSION_FAILED:
    "Não foi possível encerrar a sessão Oracle. Verifique as permissões e consulte os logs locais.",
  LOCAL_LOGS_READ_FAILED: "Não foi possível ler os logs locais.",
  ORACLE_INFO_NOT_CONNECTED:
    "Conecte-se ao Oracle antes de consultar as informações DBA.",
  ORACLE_INSTANCE_QUERY_FAILED:
    "Não foi possível consultar os dados da instância Oracle.",
  ORACLE_TABLESPACE_QUERY_FAILED:
    "Não foi possível consultar os tablespaces Oracle.",
  ORACLE_DATAFILES_QUERY_FAILED:
    "Não foi possível consultar os arquivos de dados Oracle.",
  ORACLE_PARAMETERS_QUERY_FAILED:
    "Não foi possível consultar os parâmetros Oracle.",
  SAVED_CONNECTION_STORAGE_UNAVAILABLE:
    "O armazenamento local não está disponível. Conexões salvas não podem ser acessadas.",
  SAVED_CONNECTION_NOT_FOUND: "A conexão salva não existe mais. Atualize a lista.",
  SAVED_CONNECTION_STORAGE_FAILED:
    "Não foi possível acessar as conexões salvas. Consulte os logs locais.",
  SAVED_CONNECTION_INVALID_DETAILS:
    "Confira o usuário, a senha e o IP do servidor antes de salvar.",
  SAVED_CONNECTION_PROTECTION_UNAVAILABLE:
    "O Windows não conseguiu proteger a senha. A conexão não foi salva.",
  SAVED_CONNECTION_UNREADABLE:
    "A senha salva não pode ser lida neste perfil do Windows. Informe-a novamente e salve a conexão.",
  SAVED_CONNECTION_UNSUPPORTED_VERSION:
    "Esta conexão salva precisa ser atualizada. Informe a senha e salve-a novamente.",
  SAVED_ORACLE_UNAVAILABLE:
    "Não foi possível conectar. A conexão salva foi mantida; confira os dados ou atualize a senha.",
  BACKUP_RESTORE_JOB_LIMIT:
    "Limite de 2 jobs de backup/restauração ativos atingido. Aguarde um job terminar.",
  BACKUP_RESTORE_TOOL_UNAVAILABLE:
    "Utilitário Oracle necessário não encontrado nesta máquina (verifique o Oracle Client no PATH).",
  BACKUP_RESTORE_IMPORT_CONFLICT:
    "Já existe uma importação ativa para o mesmo schema destino com tabelas sobrepostas.",
  BACKUP_RESTORE_INVALID_REQUEST:
    "Confira modo, schema, tabelas e destinos informados. Consulte os detalhes da falha.",
  BACKUP_RESTORE_PASSWORD_REQUIRED:
    "Informe a senha do banco para esta operação.",
  BACKUP_RESTORE_DUMP_ALREADY_EXISTS:
    "O arquivo de dump já existe. Escolha outro local ou confirme a sobrescrita explicitamente.",
  BACKUP_RESTORE_DUMP_NOT_FOUND:
    "O arquivo de dump informado não foi encontrado.",
  BACKUP_RESTORE_LOCAL_DIRECTORY_NOT_FOUND:
    "A pasta do arquivo local informado não existe.",
  BACKUP_RESTORE_JOB_NOT_FOUND:
    "Este job não foi encontrado. Atualize a lista de jobs.",
  BACKUP_RESTORE_INVALID_TRANSITION:
    "Este job não pode ser cancelado no estado atual.",
  BACKUP_RESTORE_START_FAILED:
    "Não foi possível iniciar o job de backup/restauração. Consulte os detalhes da falha.",
  BACKUP_RESTORE_CANCEL_FAILED:
    "Não foi possível cancelar o job. Consulte os detalhes da falha.",
  AGENDA_DATABASE_UNAVAILABLE:
    "A base local da Agenda não está disponível. Tente novamente.",
  AGENDA_QUERY_FAILED:
    "A operação na Agenda falhou. Consulte os detalhes da falha.",
  AGENDA_VALIDATION_FAILED:
    "Confira os campos informados na Agenda.",
  AGENDA_NOT_FOUND:
    "O registro não existe mais. Atualize a lista.",
  AGENDA_CONFLICT:
    "Já existe um compromisso sobreposto para esse profissional nesse horário.",
  AGENDA_LOCKED:
    "A Agenda está bloqueada. Informe a senha para continuar.",
  AGENDA_INVALID_PASSWORD:
    "Senha incorreta. Confira a senha da Agenda digitada e tente novamente — ela é a mesma definida no primeiro acesso e, sem ela, não há recuperação pelo aplicativo.",
  AGENDA_PASSWORD_ALREADY_DEFINED:
    "A senha da Agenda já está definida. Use alterar senha.",
  AGENDA_PASSWORD_NOT_DEFINED:
    "Nenhuma senha está definida para a Agenda.",
  AGENDA_AUDIT_FAILED:
    "Não foi possível registrar a auditoria da exclusão. Nada foi excluído.",
  AGENDA_EMAIL_NOT_CONFIGURED:
    "O envio de e-mail da Agenda não está disponível no momento.",
  AGENDA_EMAIL_FAILED:
    "Não foi possível enviar o e-mail. Verifique sua conexão e tente novamente.",
  AGENDA_RECOVERY_EMAIL_MISSING:
    "Nenhum e-mail de recuperação está definido para esta senha.",
};

export function getIpcErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as IpcError).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

export function normalizeIpcError(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const ipcError = error as IpcError;
    const code = ipcError.code;
    if (code === "DBA_CREATE_USER_FAILED") {
      const progress = readOracleUserCreationProgress(ipcError.operationProgress);
      if (progress) {
        return formatOracleUserCreationFailure(progress);
      }
    }
    if (typeof code === "string" && code in SAFE_MESSAGES) {
      return SAFE_MESSAGES[code]!;
    }
  }

  return "Não foi possível concluir a operação. Consulte os logs locais.";
}

export function formatIpcErrorDetails(
  command: string,
  error: unknown,
): string {
  const lines = [`Comando: ${redactSensitiveValues(command)}`];
  const ipcError =
    typeof error === "object" && error !== null
      ? (error as IpcError)
      : null;
  const backendCode =
    typeof ipcError?.code === "string"
      ? redactSensitiveValues(ipcError.code)
      : null;

  if (backendCode) {
    lines.push(`Código do backend: ${backendCode}`);
  }

  const progress = readOracleUserCreationProgress(ipcError?.operationProgress);
  if (progress) {
    lines.push(
      `Etapas Oracle concluídas: ${progress.completedSteps} de ${progress.totalSteps}`,
    );
    if (progress.currentStep !== null) {
      lines.push(
        progress.outcomeUnknown
          ? `Etapa Oracle atual: ${progress.currentStep} (resultado não confirmado)`
          : `Próxima etapa Oracle: ${progress.currentStep} (não iniciada)`,
      );
    }
    if (progress.auditFailed) {
      lines.push("Auditoria: falhou");
    }
  }

  const diagnostic = readOracleDiagnostic(ipcError?.oracleError);
  if (diagnostic?.code) {
    lines.push(`Código Oracle: ${diagnostic.code}`);
  }
  if (diagnostic?.message) {
    lines.push(
      `Mensagem original do Oracle:\n${redactSensitiveValues(diagnostic.message)}`,
    );
  }

  const backendMessage = getBackendMessage(error, ipcError);
  if (backendMessage) {
    lines.push(
      `Mensagem original do backend:\n${redactSensitiveValues(backendMessage)}`,
    );
  }

  if (lines.length === 1) {
    lines.push("O backend não retornou detalhes estruturados para esta falha.");
  }

  return lines.join("\n");
}

function readOracleUserCreationProgress(
  value: unknown,
): OracleUserCreationProgress | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const progress = value as Record<string, unknown>;
  if (
    typeof progress.completedSteps !== "number" ||
    typeof progress.totalSteps !== "number" ||
    (progress.currentStep !== null &&
      typeof progress.currentStep !== "number") ||
    typeof progress.outcomeUnknown !== "boolean" ||
    typeof progress.auditFailed !== "boolean"
  ) {
    return null;
  }

  return {
    completedSteps: progress.completedSteps,
    totalSteps: progress.totalSteps,
    currentStep: progress.currentStep,
    outcomeUnknown: progress.outcomeUnknown,
    auditFailed: progress.auditFailed,
  };
}

export function getOracleUserCreationProgress(
  error: unknown,
): OracleUserCreationProgress | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }

  return readOracleUserCreationProgress((error as IpcError).operationProgress);
}

function formatOracleUserCreationFailure(
  progress: OracleUserCreationProgress,
): string {
  if (
    progress.auditFailed &&
    progress.completedSteps === 0 &&
    progress.currentStep === null
  ) {
    return "A auditoria não pôde ser registrada. Nenhuma instrução foi enviada ao Oracle.";
  }

  const messages: string[] = [];
  if (progress.outcomeUnknown && progress.currentStep !== null) {
    messages.push(
      `A etapa ${progress.currentStep} de ${progress.totalSteps} não teve o resultado confirmado (${progress.completedSteps} etapas concluídas).`,
    );
  } else if (progress.auditFailed && progress.currentStep !== null) {
    messages.push(
      `A auditoria falhou antes da etapa ${progress.currentStep}; ela não foi enviada ao Oracle.`,
    );
  } else {
    messages.push(
      `A execução foi interrompida após ${progress.completedSteps} de ${progress.totalSteps} etapas.`,
    );
  }

  if (progress.auditFailed) {
    messages.push("Não foi possível registrar o progresso da auditoria.");
  }
  messages.push("Verifique o estado no Oracle antes de tentar novamente.");
  return messages.join(" ");
}

function readOracleDiagnostic(
  value: unknown,
): FormattedOracleDiagnostic | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const diagnostic = value as OracleDiagnostic;
  const code =
    typeof diagnostic.code === "string" &&
    /^(ORA-\d{5}|DPI-\d{4})$/.test(diagnostic.code)
      ? diagnostic.code
      : null;
  const message =
    typeof diagnostic.message === "string"
      ? diagnostic.message
      : null;

  if (!code && !message) {
    return null;
  }

  return { code, message };
}

function getBackendMessage(
  error: unknown,
  ipcError: IpcError | null,
): string | null {
  if (typeof ipcError?.message === "string" && ipcError.message.length > 0) {
    return ipcError.message;
  }
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  if (typeof error === "string" && error.length > 0) {
    return error;
  }

  return null;
}

function redactSensitiveValues(value: string): string {
  return value
    .replace(
      /(\b(?:password|passwd|pwd|token|secret|authorization|api[_-]?key|client[_-]?secret|credential)s?\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1[REDACTED]",
    )
    .replace(
      /(\bBearer\s+)[A-Za-z0-9._~+/-]+=*/gi,
      "$1[REDACTED]",
    );
}
