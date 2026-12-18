import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Eye, Repeat } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CompanyCnpjChangeConfirmDialog } from "./CompanyCnpjChangeConfirmDialog";
import { CompanyOperationProgressDialog } from "./CompanyOperationProgressDialog";
import { CompanyOperationsShell } from "./CompanyOperationsShell";
import { createInitialCompanyOperationProgress } from "./company-operation-progress";
import { digitsOnly, formatCnpjInput } from "./cnpj-format";
import {
  changeCompanyCnpj,
  previewCompanyCnpjChange,
  type CompanyCnpjChangePreview,
  type CompanyCnpjChangeResult,
  type CompanySummary,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import {
  listenCompanyOperationProgress,
  type CompanyOperationProgressEvent,
} from "@/infrastructure/tauri/events";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useNavigationStore } from "@/stores/navigation-store";
import { useToastStore } from "@/stores/toast-store";

interface CompanyChangePageProps {
  onConnectOracle?: (() => void) | undefined;
}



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

export function CompanyChangePage({ onConnectOracle }: CompanyChangePageProps) {
  const queryClient = useQueryClient();
  const showToast = useToastStore((state) => state.showToast);
  const navigateTo = useNavigationStore((state) => state.navigateTo);
  const selectCompany = useCompanySelectionStore((state) => state.selectCompany);

  const [newCnpjInput, setNewCnpjInput] = useState("");
  const [preview, setPreview] = useState<CompanyCnpjChangePreview | null>(null);
  const [previewCompanyId, setPreviewCompanyId] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [progress, setProgress] =
    useState<CompanyOperationProgressEvent | null>(null);
  const [completion, setCompletion] =
    useState<CompanyCnpjChangeResult | null>(null);

  const newCnpjDigits = digitsOnly(newCnpjInput);
  const isNewCnpjValid = newCnpjDigits.length === 14;

  const handlePreview = async (companyId: string) => {
    if (!isNewCnpjValid || isPreviewing) return;
    setIsPreviewing(true);
    try {
      const result = await previewCompanyCnpjChange(companyId, newCnpjDigits);
      setPreview(result);
      setPreviewCompanyId(companyId);
    } catch (error) {
      setPreview(null);
      setPreviewCompanyId(null);
      showToast({
        title: "Falha na prévia da troca de empresa",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleExecute = async (company: CompanySummary) => {
    if (!preview || isExecuting) return;
    const tableCount = new Set(
      preview.targets.map((target) => target.tableName),
    ).size;
    setIsExecuting(true);
    setCompletion(null);
    setProgress(
      createInitialCompanyOperationProgress(
        "change_company_cnpj",
        preview.targetCount,
        tableCount,
      ),
    );
    let unlisten: (() => void) | undefined;
    let finishedSuccessfully = false;
    try {
      try {
        unlisten = await listenCompanyOperationProgress((event) => {
          if (event.operation === "change_company_cnpj") {
            setProgress(event);
          }
        });
      } catch {
        // Sem listener de progresso a operação continua e o resultado final
        // continua sendo exibido normalmente.
      }
      const result = await changeCompanyCnpj(
        company.companyId ?? "",
        preview.newCompanyId,
      );
      finishedSuccessfully = true;
      setCompletion(result);
      selectCompany({
        ...company,
        companyId: preview.newCompanyId,
      });
      void queryClient.invalidateQueries({ queryKey: ["companies"] });
    } catch (error) {
      setIsConfirming(false);
      setProgress(null);
      setCompletion(null);
      showToast({
        title: "Falha na troca de empresa",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      unlisten?.();
      setIsExecuting(false);
      if (!finishedSuccessfully) {
        setProgress(null);
        setCompletion(null);
      }
    }
  };

  const handleCloseCompleted = () => {
    setIsConfirming(false);
    setProgress(null);
    setCompletion(null);
    setPreview(null);
    setPreviewCompanyId(null);
    setNewCnpjInput("");
    setIsExecuting(false);
  };

  const previewMatchesInput =
    preview !== null &&
    previewCompanyId !== null &&
    digitsOnly(preview.newCompanyId) === newCnpjDigits;
  const canExecute =
    previewMatchesInput &&
    !preview.destinationExists &&
    preview.targetCount > 0 &&
    !isExecuting;

  return (
    <CompanyOperationsShell
      title="Troca Empresa"
      description="Altera o CNPJ da empresa selecionada e todas as referências a ele na base."
      onConnectOracle={onConnectOracle}
    >
      {({ company }) => (
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <CardHeader className="border-b border-border/70">
              <CardTitle className="flex items-center gap-2 text-xl">
                <Repeat aria-hidden="true" className="size-5" />
                Troca Empresa
              </CardTitle>
              <CardDescription>
                Insira o novo CNPJ. A troca roda em uma única transação com
                rollback em caso de falha.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 p-6">
              <div className="grid gap-4 sm:max-w-md">
                <div className="space-y-2">
                  <Label htmlFor="company-change-new-cnpj">Novo CNPJ</Label>
                  <Input
                    id="company-change-new-cnpj"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="00.000.000/0000-00"
                    value={newCnpjInput}
                    onChange={(event) => {
                      setNewCnpjInput(formatCnpjInput(event.target.value));
                      setPreview(null);
                      setPreviewCompanyId(null);
                    }}
                  />
                  {newCnpjInput.length > 0 && !isNewCnpjValid ? (
                    <p className="text-sm text-muted-foreground">
                      Informe os 14 dígitos do CNPJ.
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={
                      !company.companyId || !isNewCnpjValid || isPreviewing
                    }
                    onClick={() => void handlePreview(company.companyId ?? "")}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <Eye aria-hidden="true" className="size-4" />
                    {isPreviewing ? "Consultando…" : "Visualizar impacto"}
                  </Button>
                  <Button
                    disabled={!canExecute || !company.companyId}
                    onClick={() => setIsConfirming(true)}
                    size="sm"
                    type="button"
                    variant="destructive"
                  >
                    Trocar CNPJ
                  </Button>
                </div>
              </div>

              <ul className="space-y-2">
                <WarningLine>
                  Esta opção altera o CNPJ da empresa selecionada.
                </WarningLine>
                <WarningLine>
                  Antes de executar o procedimento, é obrigatório realizar um
                  backup completo da base de dados, garantindo a integridade
                  das informações.{" "}
                  <button
                    className="font-medium text-primary underline underline-offset-4"
                    onClick={() => navigateTo("backup-restore")}
                    type="button"
                  >
                    Abrir Backup e Restauração
                  </button>
                </WarningLine>
                <WarningLine>
                  Atenção: este procedimento irá alterar todos os dados da
                  base de dados.
                </WarningLine>
                <WarningLine>
                  Serão alterados os campos: EMPRESA_ID, SIAC_EMPRESA_ID,
                  EMPRESA_ALTERACAO, EMPRESA_USO.
                </WarningLine>
              </ul>

              {preview && previewMatchesInput ? (
                <div className="space-y-3" aria-live="polite">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">
                      {preview.targetCount} coluna(s) em{" "}
                      {new Set(preview.targets.map((t) => t.tableName)).size}{" "}
                      tabela(s) serão atualizadas
                    </p>
                    {preview.destinationExists ? (
                      <Badge variant="destructive">
                        CNPJ de destino já cadastrado
                      </Badge>
                    ) : (
                      <Badge variant="secondary">Destino disponível</Badge>
                    )}
                  </div>
                  {preview.destinationExists ? (
                    <p className="text-sm text-destructive" role="alert">
                      Já existe uma empresa com este CNPJ. A troca está
                      bloqueada para não misturar os dados das duas empresas;
                      informe outro CNPJ.
                    </p>
                  ) : null}
                  {preview.targets.length > 0 ? (
                    <div className="max-h-64 overflow-auto">
                      <DataGrid
                        aria-label="Tabelas e colunas afetadas pela troca de empresa"
                        className="min-w-[420px]"
                      >
                        <thead>
                          <tr>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Tabela
                            </th>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Coluna
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.targets.map((target) => (
                            <tr key={`${target.tableName}.${target.columnName}`}>
                              <td className="technical-label text-xs">
                                {target.tableName}
                              </td>
                              <td className="technical-label text-xs">
                                {target.columnName}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </DataGrid>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground" role="status">
                      Nenhuma tabela do schema conectado referencia esta
                      empresa.
                    </p>
                  )}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {isConfirming && preview && progress ? (
            <CompanyOperationProgressDialog
              companyLabel={
                company.legalName ?? company.tradeName ?? "Empresa selecionada"
              }
              completed={completion !== null}
              completionSummary={
                completion
                  ? `${completion.affectedRows} registro(s) afetados em ${completion.updatedTables} tabela(s).`
                  : null
              }
              fallbackTables={
                new Set(preview.targets.map((target) => target.tableName)).size
              }
              fallbackTotal={preview.targetCount}
              fromCnpj={preview.companyId}
              onClose={completion ? handleCloseCompleted : undefined}
              operation="change_company_cnpj"
              progress={progress}
              toCnpj={preview.newCompanyId}
            />
          ) : isConfirming && preview ? (
            <CompanyCnpjChangeConfirmDialog
              companyName={
                company.legalName ?? company.tradeName ?? "Empresa selecionada"
              }
              fromCnpj={preview.companyId}
              isExecuting={isExecuting}
              onCancel={() => !isExecuting && setIsConfirming(false)}
              onConfirm={() => void handleExecute(company)}
              tableCount={
                new Set(preview.targets.map((target) => target.tableName)).size
              }
              targetCount={preview.targetCount}
              toCnpj={preview.newCompanyId}
            />
          ) : null}
        </div>
      )}
    </CompanyOperationsShell>
  );
}
