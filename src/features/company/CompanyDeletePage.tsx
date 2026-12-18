import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Eye, LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/features/dba/components/ConfirmDialog";
import { CompanyOperationProgressDialog } from "./CompanyOperationProgressDialog";
import { CompanyOperationsShell } from "./CompanyOperationsShell";
import { createInitialCompanyOperationProgress } from "./company-operation-progress";
import {
  deleteCompany,
  previewCompanyTransfer,
  transferCompanyRegistrations,
  validateCompanyDeletion,
  type CompanyDeletionResult,
  type CompanySummary,
  type CompanyTransferPreview,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import {
  listenCompanyOperationProgress,
  type CompanyOperationProgressEvent,
} from "@/infrastructure/tauri/events";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useNavigationStore } from "@/stores/navigation-store";
import { useToastStore } from "@/stores/toast-store";

interface CompanyDeletePageProps {
  onConnectOracle?: (() => void) | undefined;
}

type TransferKind = "registrations" | "employees";

const TRANSFER_COPY: Record<
  TransferKind,
  {
    title: string;
    checkboxLabel: string;
    deactivateLabel: string;
    buttonLabel: string;
    nounPlural: string;
  }
> = {
  employees: {
    title: "Funcionários",
    checkboxLabel: "Transferir funcionários",
    deactivateLabel: "Desativar funcionários",
    buttonLabel: "Transferir funcionários",
    nounPlural: "funcionário(s)",
  },
  registrations: {
    title: "Clientes",
    checkboxLabel: "Transferir cadastros",
    deactivateLabel: "Desativar cadastros",
    buttonLabel: "Transferir cadastros",
    nounPlural: "cadastro(s)",
  },
};

function WarningLine({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2 text-sm text-muted-foreground">
      <AlertTriangle
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-destructive"
      />
      <span>{children}</span>
    </li>
  );
}

function companyLabel(company: CompanySummary): string {
  const id = company.companyId ?? "—";
  const name = company.legalName ?? company.tradeName;
  return name ? `${id} — ${name}` : id;
}

function TransferCard({
  kind,
  company,
  companies,
  onTransferred,
}: {
  kind: TransferKind;
  company: CompanySummary;
  companies: CompanySummary[];
  onTransferred: () => void;
}) {
  const showToast = useToastStore((state) => state.showToast);
  const copy = TRANSFER_COPY[kind];
  const [enabled, setEnabled] = useState(false);
  const [destinationId, setDestinationId] = useState("");
  const [deactivate, setDeactivate] = useState(false);
  const [preview, setPreview] = useState<CompanyTransferPreview | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);

  const destinations = companies.filter(
    (candidate) =>
      candidate.companyId &&
      candidate.companyId !== company.companyId,
  );
  const previewMatches =
    preview !== null &&
    preview.destinationCompanyId === destinationId &&
    preview.originCompanyId === company.companyId;
  const previewCount =
    kind === "registrations"
      ? preview?.registrationsCount
      : preview?.employeesCount;
  const canPreview = enabled && destinationId.length > 0 && !isPreviewing;
  const canExecute =
    enabled &&
    destinationId.length > 0 &&
    previewMatches &&
    preview?.destinationExists === true &&
    !isExecuting;

  const resetPreview = () => setPreview(null);

  const handlePreview = async () => {
    if (!company.companyId || !canPreview) return;
    setIsPreviewing(true);
    try {
      setPreview(
        await previewCompanyTransfer(company.companyId, destinationId),
      );
    } catch (error) {
      setPreview(null);
      showToast({
        title: "Falha na prévia da transferência",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleExecute = async () => {
    if (!company.companyId || !canExecute || isExecuting) return;
    setIsExecuting(true);
    try {
      const result = await transferCompanyRegistrations({
        originCompanyId: company.companyId,
        destinationCompanyId: destinationId,
        transferRegistrations: kind === "registrations",
        deactivateRegistrations: kind === "registrations" && deactivate,
        transferEmployees: kind === "employees",
        deactivateEmployees: kind === "employees" && deactivate,
      });
      const affected =
        kind === "registrations"
          ? result.registrationsAffected
          : result.employeesAffected;
      showToast({
        title: copy.buttonLabel,
        description: `${affected} ${copy.nounPlural} transferido(s) para ${destinationId}.`,
      });
      setIsConfirming(false);
      setPreview(null);
      onTransferred();
    } catch (error) {
      setIsConfirming(false);
      showToast({
        title: "Falha na transferência",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border/70">
        <CardTitle className="text-lg">{copy.title}</CardTitle>
        <CardDescription>
          Move {copy.nounPlural} da empresa selecionada para outra empresa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-6">
        <label className="flex items-center gap-2 text-sm">
          <input
            checked={enabled}
            onChange={(event) => {
              setEnabled(event.target.checked);
              resetPreview();
            }}
            type="checkbox"
          />
          {copy.checkboxLabel}
        </label>

        <div className="space-y-2">
          <Label htmlFor={`transfer-${kind}-destination`}>
            Selecione a empresa de destino
          </Label>
          <select
            className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2 text-sm"
            disabled={!enabled}
            id={`transfer-${kind}-destination`}
            onChange={(event) => {
              setDestinationId(event.target.value);
              resetPreview();
            }}
            value={destinationId}
          >
            <option value="">Selecione…</option>
            {destinations.map((candidate) => (
              <option
                key={candidate.companyId}
                value={candidate.companyId ?? ""}
              >
                {companyLabel(candidate)}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            checked={deactivate}
            disabled={!enabled}
            onChange={(event) => {
              setDeactivate(event.target.checked);
              resetPreview();
            }}
            type="checkbox"
          />
          {copy.deactivateLabel}
        </label>

        {previewMatches ? (
          <div className="space-y-2" aria-live="polite">
            {preview.destinationExists ? (
              <p className="text-sm">
                <strong>{previewCount}</strong> {copy.nounPlural} serão
                transferidos para {destinationId}
                {deactivate
                  ? kind === "registrations"
                    ? " e marcados como Inativo."
                    : " e marcados como inativos (ATIVO = N)."
                  : "."}
              </p>
            ) : (
              <p className="text-sm text-destructive" role="alert">
                A empresa de destino não foi encontrada. Atualize a lista de
                empresas.
              </p>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!canPreview}
            onClick={() => void handlePreview()}
            size="sm"
            type="button"
            variant="outline"
          >
            <Eye aria-hidden="true" className="size-4" />
            {isPreviewing ? "Consultando…" : "Visualizar contagens"}
          </Button>
          <Button
            disabled={!canExecute}
            onClick={() => setIsConfirming(true)}
            size="sm"
            type="button"
          >
            {copy.buttonLabel}
          </Button>
        </div>
      </CardContent>

      {isConfirming && preview && previewCount !== undefined ? (
        <ConfirmDialog
          destructive={false}
          title={copy.buttonLabel}
          description={`DESEJA REALMENTE TRANSFERIR ${previewCount} ${copy.nounPlural} DE ${preview.originCompanyId} PARA ${preview.destinationCompanyId}?${deactivate ? " Os registros transferidos serão desativados." : ""}`}
          confirmLabel={isExecuting ? "Transferindo…" : copy.buttonLabel}
          cancelLabel="Cancelar"
          onCancel={() => !isExecuting && setIsConfirming(false)}
          onConfirm={() => void handleExecute()}
        />
      ) : null}
    </Card>
  );
}

function linkedRecordsSummary(
  employeesCount: number,
  registrationsCount: number,
) {
  const parts: string[] = [];
  if (employeesCount > 0) {
    parts.push(`${employeesCount} funcionário(s)`);
  }
  if (registrationsCount > 0) {
    parts.push(`${registrationsCount} cadastro(s)`);
  }
  return parts.join(" e ");
}

function DeleteCompanyCard({
  company,
  onDeleted,
}: {
  company: CompanySummary;
  onDeleted: () => void;
}) {
  const showToast = useToastStore((state) => state.showToast);
  const navigateTo = useNavigationStore((state) => state.navigateTo);
  const companyId = company.companyId ?? null;
  const [isConfirming, setIsConfirming] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [progress, setProgress] =
    useState<CompanyOperationProgressEvent | null>(null);
  const [completion, setCompletion] = useState<CompanyDeletionResult | null>(
    null,
  );

  const validationQuery = useQuery({
    queryKey: ["company-deletion-validation", companyId],
    queryFn: () => validateCompanyDeletion(companyId ?? ""),
    enabled: companyId !== null && companyId.length > 0,
    retry: false,
    staleTime: 0,
  });
  const validation = validationQuery.data;
  const validationMatches =
    validation !== undefined && validation.companyId === companyId;
  const isValidationBusy = validationQuery.isFetching;
  const canExecute =
    companyId !== null &&
    validationMatches &&
    validation.canDelete &&
    !isValidationBusy &&
    !isExecuting;
  const employeesCount = validationMatches ? validation.employeesCount : 0;
  const registrationsCount = validationMatches
    ? validation.registrationsCount
    : 0;
  const stockTransferReferencesCount = validationMatches
    ? validation.stockTransferReferencesCount
    : 0;
  const hasStockTransferReferences = stockTransferReferencesCount > 0;
  const hasLinkedRecords =
    validationMatches && (employeesCount > 0 || registrationsCount > 0);
  const defaultCompanyBlocked =
    validationMatches &&
    validation.isDefaultCompany &&
    validation.defaultReplacementCompanyId === null;
  const stockTransferWarning = hasStockTransferReferences
    ? `Existem ${stockTransferReferencesCount} registro(s) em TRANSFERENCIA_ESTOQUE referenciando esta empresa ou sem empresa correspondente (origem/destino). Esses registros não serão excluídos e as constraints de transferência de estoque ficarão inválidas.`
    : null;

  const handleExecute = async () => {
    if (!companyId || !canExecute || isExecuting) return;
    setIsExecuting(true);
    setCompletion(null);
    setProgress(createInitialCompanyOperationProgress("delete_company", 0, 0));
    let unlisten: (() => void) | undefined;
    let succeeded = false;
    try {
      try {
        unlisten = await listenCompanyOperationProgress((event) => {
          if (event.operation === "delete_company") {
            setProgress(event);
          }
        });
      } catch {
        // Sem listener de progresso a operação continua e o resultado final
        // continua sendo exibido normalmente.
      }
      const result = await deleteCompany(companyId);
      succeeded = true;
      setCompletion(result);
    } catch (error) {
      setIsConfirming(false);
      setProgress(null);
      setCompletion(null);
      showToast({
        title: "Falha na exclusão da empresa",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      unlisten?.();
      setIsExecuting(false);
      if (!succeeded) {
        setProgress(null);
      }
    }
  };

  const handleCloseCompleted = () => {
    setIsConfirming(false);
    setProgress(null);
    setCompletion(null);
    onDeleted();
  };

  return (
    <Card className="overflow-hidden border-destructive/40">
      <CardHeader className="border-b border-border/70">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Trash2 aria-hidden="true" className="size-5 text-destructive" />
          Deleta Empresa
        </CardTitle>
        <CardDescription>
          Remove permanentemente a empresa selecionada da base de dados.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-6">
        <ul className="space-y-2">
          <WarningLine>
            Este procedimento removerá permanentemente a empresa selecionada
            da base de dados.
          </WarningLine>
          <WarningLine>A ação não poderá ser desfeita.</WarningLine>
          <WarningLine>
            É fortemente recomendado realizar um backup completo da base de
            dados antes de prosseguir, a fim de garantir a integridade e a
            segurança das informações.{" "}
            <button
              className="font-medium text-primary underline underline-offset-4"
              onClick={() => navigateTo("backup-restore")}
              type="button"
            >
              Abrir Backup e Restauração
            </button>
          </WarningLine>
        </ul>

        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!canExecute}
            onClick={() => setIsConfirming(true)}
            size="sm"
            type="button"
            variant="destructive"
          >
            Deletar empresa
          </Button>
        </div>

        {isValidationBusy ? (
          <p
            className="flex items-center gap-2 text-sm text-muted-foreground"
            role="status"
          >
            <LoaderCircle
              aria-hidden="true"
              className="size-4 animate-spin motion-reduce:animate-none"
            />
            Validando funcionários e cadastros vinculados…
          </p>
        ) : validationQuery.isError ? (
          <div className="space-y-2" role="alert">
            <p className="text-sm text-destructive">
              Não foi possível validar a exclusão da empresa:{" "}
              {normalizeIpcError(validationQuery.error)}
            </p>
            <Button
              onClick={() => void validationQuery.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              Tentar novamente
            </Button>
          </div>
        ) : validationMatches && validation.canDelete ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground" role="status">
              Sem funcionários ou cadastros vinculados. Exclusão liberada.
            </p>
            {stockTransferWarning ? (
              <div
                className="flex gap-2 rounded-[var(--radius-control)] border border-warning/50 bg-warning/10 px-4 py-3"
                data-testid="company-deletion-stock-transfer-warning"
                role="status"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                <p className="text-sm text-foreground">
                  {stockTransferWarning}
                </p>
              </div>
            ) : null}
          </div>
        ) : validationMatches ? (
          <div className="space-y-3">
            {hasLinkedRecords || defaultCompanyBlocked ? (
              <div
                className="space-y-2 rounded-[var(--radius-control)] border border-destructive/40 bg-destructive/10 px-4 py-3"
                role="alert"
              >
                {hasLinkedRecords ? (
                  <p className="text-sm text-destructive">
                    Não é possível excluir: a empresa ainda possui{" "}
                    {linkedRecordsSummary(employeesCount, registrationsCount)}.
                    Transfira esses registros para outra empresa antes de
                    excluir.
                  </p>
                ) : null}
                {defaultCompanyBlocked ? (
                  <p className="text-sm text-destructive">
                    Esta é a empresa padrão e não existe outra empresa para
                    substituí-la. Cadastre outra empresa antes de excluí-la.
                  </p>
                ) : null}
              </div>
            ) : null}
            {stockTransferWarning ? (
              <div
                className="flex gap-2 rounded-[var(--radius-control)] border border-warning/50 bg-warning/10 px-4 py-3"
                data-testid="company-deletion-stock-transfer-warning"
                role="status"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                <p className="text-sm text-foreground">
                  {stockTransferWarning}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>

      {isConfirming && progress ? (
        <CompanyOperationProgressDialog
          companyLabel={
            company.legalName ??
            company.tradeName ??
            company.companyId ??
            "Empresa selecionada"
          }
          completed={completion !== null}
          completionSummary={
            completion
              ? `${completion.deletedRows} registro(s) excluídos em ${completion.deletedTables} tabela(s).${completion.defaultReassignedTo ? ` Empresa padrão reassumida por ${completion.defaultReassignedTo}.` : ""}`
              : null
          }
          fallbackTables={0}
          fallbackTotal={0}
          onClose={completion ? handleCloseCompleted : undefined}
          operation="delete_company"
          progress={progress}
        />
      ) : isConfirming ? (
        <ConfirmDialog
          title="Excluir empresa"
          description={`${company.companyId ?? ""} — ${company.legalName ?? company.tradeName ?? ""}. DESEJA REALMENTE EXCLUIR ESTA EMPRESA? ESTA AÇÃO NÃO PODERÁ SER REVERTIDA.${stockTransferWarning ? ` ATENÇÃO: ${stockTransferWarning}` : ""}`}
          confirmLabel={isExecuting ? "Excluindo…" : "Excluir empresa"}
          cancelLabel="Cancelar"
          onCancel={() => !isExecuting && setIsConfirming(false)}
          onConfirm={() => void handleExecute()}
        />
      ) : null}
    </Card>
  );
}

export function CompanyDeletePage({ onConnectOracle }: CompanyDeletePageProps) {
  const queryClient = useQueryClient();
  const clearSelection = useCompanySelectionStore(
    (state) => state.clearSelection,
  );

  const invalidateCompanies = () => {
    void queryClient.invalidateQueries({ queryKey: ["companies"] });
  };
  const invalidateAfterTransfer = () => {
    invalidateCompanies();
    void queryClient.invalidateQueries({
      queryKey: ["company-deletion-validation"],
    });
  };

  return (
    <CompanyOperationsShell
      title="Deleta Empresa"
      description="Transfere cadastros e funcionários e exclui a empresa selecionada."
      onConnectOracle={onConnectOracle}
    >
      {({ company, companies }) => (
        <div className="grid items-start gap-6 xl:grid-cols-3">
          <TransferCard
            company={company}
            companies={companies}
            kind="employees"
            onTransferred={invalidateAfterTransfer}
          />
          <TransferCard
            company={company}
            companies={companies}
            kind="registrations"
            onTransferred={invalidateAfterTransfer}
          />
          <DeleteCompanyCard
            company={company}
            onDeleted={() => {
              clearSelection();
              invalidateCompanies();
            }}
          />
        </div>
      )}
    </CompanyOperationsShell>
  );
}
