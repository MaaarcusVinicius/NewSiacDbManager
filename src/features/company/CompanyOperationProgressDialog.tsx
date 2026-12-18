import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  LoaderCircle,
  Repeat,
  Trash2,
} from "lucide-react";
import type {
  CompanyOperationKind,
  CompanyOperationProgressEvent,
} from "@/infrastructure/tauri/events";
import { Button } from "@/components/ui/button";
import { CompanyCnpjChangeAnimation } from "./CompanyCnpjChangeAnimation";
import { CompanyDeletionAnimation } from "./CompanyDeletionAnimation";

interface CompanyOperationProgressDialogProps {
  operation: CompanyOperationKind;
  companyLabel: string;
  fromCnpj?: string | null;
  toCnpj?: string | null;
  fallbackTotal: number;
  fallbackTables: number;
  progress: CompanyOperationProgressEvent;
  completed?: boolean;
  completionSummary?: string | null;
  onClose?: (() => void) | undefined;
}

const STAGE_ORDER = [
  "validating",
  "discovering",
  "updating",
  "committing",
] as const;

type StageKey = (typeof STAGE_ORDER)[number];

const CHANGE_STAGE_LABELS: Record<StageKey, string> = {
  validating: "Validar empresa e destino",
  discovering: "Descobrir tabelas e colunas",
  updating: "Atualizar referências",
  committing: "Confirmar transação",
};

const DELETE_STAGE_LABELS: Record<StageKey, string> = {
  validating: "Validar empresa",
  discovering: "Descobrir tabelas e colunas",
  updating: "Excluir registros",
  committing: "Confirmar transação",
};

function statusMessage(progress: CompanyOperationProgressEvent): string {
  switch (progress.stage) {
    case "validating":
      return "Validando empresa e destino no Oracle…";
    case "discovering":
      return "Lendo o dicionário de dados e ordenando as tabelas…";
    case "committing":
      return "Confirmando a transação (COMMIT) no Oracle…";
    case "rolling_back":
      return "Falha detectada: revertendo a transação (ROLLBACK) no Oracle…";
    case "updating":
      if (progress.currentTable) {
        return progress.currentColumn
          ? `Processando ${progress.currentTable} · ${progress.currentColumn}`
          : `Processando ${progress.currentTable}`;
      }
      return "Processando tabelas…";
  }
}

export function CompanyOperationProgressDialog({
  operation,
  companyLabel,
  fromCnpj,
  toCnpj,
  fallbackTotal,
  fallbackTables,
  progress,
  completed = false,
  completionSummary = null,
  onClose,
}: CompanyOperationProgressDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [recentTables, setRecentTables] = useState<string[]>([]);
  const previousTableRef = useRef<string | null>(null);
  const previousTablesCompletedRef = useRef(0);

  const isChange = operation === "change_company_cnpj";
  const isCompleted = completed;
  const isRollingBack = !isCompleted && progress.stage === "rolling_back";
  const stageLabels = isChange ? CHANGE_STAGE_LABELS : DELETE_STAGE_LABELS;

  const total = progress.total > 0 ? progress.total : fallbackTotal;
  const tablesTotal =
    progress.tablesTotal > 0 ? progress.tablesTotal : fallbackTables;
  const processed = isCompleted
    ? total
    : Math.min(Math.max(progress.processed, 0), total);
  const tablesCompleted = isCompleted
    ? tablesTotal
    : Math.min(progress.tablesCompleted, tablesTotal);
  const percent = isCompleted
    ? 100
    : total > 0
      ? Math.max(0, Math.min(100, Math.round((processed / total) * 100)))
      : 0;
  const activeStageIndex = isCompleted
    ? STAGE_ORDER.length
    : isRollingBack
      ? STAGE_ORDER.length - 1
      : Math.max(0, STAGE_ORDER.indexOf(progress.stage as StageKey));

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        event.preventDefault();
      }
      if (event.key === "Escape" && isCompleted) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isCompleted, onClose]);

  useEffect(() => {
    if (
      progress.tablesCompleted > previousTablesCompletedRef.current &&
      previousTableRef.current
    ) {
      const completedTable = previousTableRef.current;
      setRecentTables((current) => [
        ...current.filter((table) => table !== completedTable),
        completedTable,
      ].slice(-5));
    }
    previousTablesCompletedRef.current = progress.tablesCompleted;
    if (progress.currentTable) {
      previousTableRef.current = progress.currentTable;
    }
  }, [progress.currentTable, progress.tablesCompleted]);

  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center bg-foreground/50 p-4">
      <div
        aria-busy={!isCompleted}
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
        data-testid="company-operation-progress-dialog"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="border-b border-border/70 px-6 py-5">
          <div className="flex items-start gap-3">
            <span
              className={
                isCompleted
                  ? "grid size-10 shrink-0 place-items-center rounded-full bg-success/12 text-success"
                  : isChange
                    ? "grid size-10 shrink-0 place-items-center rounded-full bg-primary/12 text-primary"
                    : "grid size-10 shrink-0 place-items-center rounded-full bg-destructive/12 text-destructive"
              }
            >
              {isCompleted ? (
                <CheckCircle2 aria-hidden="true" className="size-5" />
              ) : isChange ? (
                <Repeat aria-hidden="true" className="size-5" />
              ) : (
                <Trash2 aria-hidden="true" className="size-5" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="technical-label text-[10px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
                {isChange ? "Empresas / Troca Empresa" : "Empresas / Deleta Empresa"}
              </p>
              <h2
                className="mt-0.5 text-lg font-semibold tracking-[-0.02em]"
                id={titleId}
              >
                {isCompleted
                  ? isChange
                    ? "Troca de CNPJ concluída"
                    : "Operação concluída"
                  : isChange
                    ? "Trocando CNPJ da empresa"
                    : "Excluindo empresa"}
              </h2>
              <p
                className="mt-1 text-sm leading-5 text-muted-foreground"
                id={descriptionId}
              >
                {companyLabel}
              </p>
            </div>
          </div>

          {isChange && fromCnpj && toCnpj ? (
            <div className="mt-4">
              <CompanyCnpjChangeAnimation
                completed={isCompleted}
                fromCnpj={fromCnpj}
                toCnpj={toCnpj}
              />
            </div>
          ) : !isChange ? (
            <div className="mt-4">
              <CompanyDeletionAnimation
                companyLabel={companyLabel}
                completed={isCompleted}
              />
            </div>
          ) : null}
        </div>

        <div className="space-y-5 px-6 py-5">
          <ol aria-label="Etapas da operação" className="grid gap-2 sm:grid-cols-2">
            {STAGE_ORDER.map((stage, index) => {
              const isDone = index < activeStageIndex;
              const isActive = index === activeStageIndex;
              return (
                <li
                  className={
                    isActive && isRollingBack
                      ? "flex items-center gap-2 rounded-[var(--radius-control)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      : isActive
                        ? "flex items-center gap-2 rounded-[var(--radius-control)] border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-medium text-foreground"
                        : isDone
                          ? "flex items-center gap-2 rounded-[var(--radius-control)] border border-success/30 bg-success/10 px-3 py-2 text-sm text-success"
                          : "flex items-center gap-2 rounded-[var(--radius-control)] border border-border/70 bg-muted/30 px-3 py-2 text-sm text-muted-foreground"
                  }
                  data-stage={stage}
                  key={stage}
                >
                  {isActive && isRollingBack ? (
                    <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                  ) : isActive ? (
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                    />
                  ) : isDone ? (
                    <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
                  ) : (
                    <Circle aria-hidden="true" className="size-4 shrink-0 opacity-60" />
                  )}
                  <span>{stageLabels[stage]}</span>
                </li>
              );
            })}
          </ol>

          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p
                aria-live="polite"
                className={
                  isCompleted
                    ? "text-sm font-medium text-success"
                    : isRollingBack
                      ? "text-sm font-medium text-destructive"
                      : "text-sm font-medium text-foreground"
                }
              >
                {isCompleted
                  ? isChange
                    ? "Troca de CNPJ concluída com sucesso no Oracle."
                    : "Operação concluída com sucesso no Oracle."
                  : statusMessage(progress)}
              </p>
              <span
                className={
                  isCompleted
                    ? "font-mono text-sm font-semibold text-success"
                    : "font-mono text-sm font-semibold text-primary"
                }
              >
                {percent}%
              </span>
            </div>
            <div
              aria-label="Progresso da operação"
              aria-valuemax={100}
              aria-valuemin={0}
              aria-valuenow={percent}
              aria-valuetext={`${processed} de ${total} coluna(s) processada(s), ${tablesCompleted} de ${tablesTotal} tabela(s) concluída(s)`}
              className="h-2.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
            >
              <div
                className={
                  isCompleted
                    ? "h-full bg-success transition-[width] duration-300"
                    : isRollingBack
                      ? "h-full bg-destructive/70 transition-[width] duration-300"
                      : "h-full bg-primary transition-[width] duration-300"
                }
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {processed} de {total} coluna(s) processada(s)
              </span>
              <span>
                {tablesCompleted} de {tablesTotal} tabela(s) concluída(s)
              </span>
            </div>
          </div>

          {isCompleted ? (
            <div
              className="flex gap-3 rounded-[var(--radius-control)] border border-success/40 bg-success/10 px-4 py-3.5"
              data-testid="company-operation-completion"
              role="status"
            >
              <CheckCircle2
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-success"
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-success">
                  Operação concluída com sucesso
                </p>
                <p className="text-sm leading-5 text-foreground">
                  {completionSummary ??
                    "As alterações foram confirmadas no banco de dados."}
                </p>
              </div>
            </div>
          ) : (
            <div
              className="rounded-[var(--radius-control)] border border-border bg-muted/30 px-4 py-3"
              data-testid="company-operation-current-table"
            >
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Tabela atual
              </p>
              {progress.currentTable ? (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold break-all text-foreground">
                    {progress.currentTable}
                  </span>
                  {progress.currentColumn ? (
                    <span className="rounded-[calc(var(--radius-control)-4px)] border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs text-primary">
                      {progress.currentColumn}
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">
                  {progress.stage === "validating"
                    ? "Validando dados da empresa…"
                    : progress.stage === "discovering"
                      ? "Lendo tabelas e colunas do schema conectado…"
                      : progress.stage === "committing"
                        ? "Todas as tabelas processadas; aguardando COMMIT…"
                        : progress.stage === "rolling_back"
                          ? "Aguardando ROLLBACK…"
                          : "Preparando próxima tabela…"}
                </p>
              )}
            </div>
          )}

          {recentTables.length > 0 ? (
            <div className="space-y-1.5" data-testid="company-operation-recent-tables">
              <p className="text-xs font-medium text-muted-foreground">
                Últimas tabelas concluídas
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recentTables.map((table) => (
                  <span
                    className="rounded-[calc(var(--radius-control)-4px)] border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[11px] text-success"
                    key={table}
                  >
                    {table}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {!isCompleted && progress.affectedRows > 0 ? (
            <p className="text-xs text-muted-foreground">
              Registros afetados até agora:{" "}
              <strong className="font-semibold text-foreground">
                {progress.affectedRows.toLocaleString("pt-BR")}
              </strong>
            </p>
          ) : null}
        </div>

        {isCompleted && onClose ? (
          <div className="flex justify-end border-t border-border/70 px-6 py-4">
            <Button autoFocus onClick={onClose} type="button">
              <CheckCircle2 aria-hidden="true" className="size-4" />
              Fechar
            </Button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
