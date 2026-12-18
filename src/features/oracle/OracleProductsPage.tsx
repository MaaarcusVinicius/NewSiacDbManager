import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Database, RefreshCw, Save, Trash2, Unplug } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataGrid } from "@/components/ui/data-grid";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  OracleConnectionRequest,
  SavedOracleConnection,
} from "@/infrastructure/tauri/commands";
import {
  deleteSavedOracleConnection,
  listSavedOracleConnections,
  saveOracleConnection,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useOracleSessionStore } from "@/stores/oracle-session-store";

const EMPTY_REQUEST: OracleConnectionRequest = {
  username: "",
  password: "",
  serverIp: "",
};

const IPV4_PATTERN =
  "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(?:\\.(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)){3}";

export function OracleProductsPage() {
  const [request, setRequest] = useState(EMPTY_REQUEST);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnectingSaved, setIsConnectingSaved] = useState(false);
  const [isSavingConnection, setIsSavingConnection] = useState(false);
  const [isDeletingConnection, setIsDeletingConnection] = useState(false);
  const [isLoadingProducts, setIsLoadingProducts] = useState(false);
  const [isLoadingSavedConnections, setIsLoadingSavedConnections] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [savedConnections, setSavedConnections] = useState<SavedOracleConnection[]>([]);
  const [selectedSavedConnectionId, setSelectedSavedConnectionId] = useState<number | null>(null);
  const [connectionToDelete, setConnectionToDelete] =
    useState<SavedOracleConnection | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const connection = useOracleSessionStore((state) => state.connection);
  const products = useOracleSessionStore((state) => state.products);
  const productsLoaded = useOracleSessionStore((state) => state.productsLoaded);
  const connect = useOracleSessionStore((state) => state.connect);
  const connectSaved = useOracleSessionStore((state) => state.connectSaved);
  const disconnect = useOracleSessionStore((state) => state.disconnect);
  const loadActiveProducts = useOracleSessionStore(
    (state) => state.loadActiveProducts,
  );
  const connected = connection !== null;
  const isBusy = isConnecting || isConnectingSaved || isSavingConnection || isDeletingConnection;

  const updateRequest = useCallback(
    (field: keyof OracleConnectionRequest, value: string) => {
      setRequest((current) => ({ ...current, [field]: value }));
      setSelectedSavedConnectionId(null);
      setNoticeMessage(null);
    },
    [],
  );

  const loadSavedConnections = useCallback(async () => {
    setIsLoadingSavedConnections(true);
    try {
      setSavedConnections(await listSavedOracleConnections());
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsLoadingSavedConnections(false);
    }
  }, []);

  useEffect(() => {
    void loadSavedConnections();
  }, [loadSavedConnections]);

  const handleConnect = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setErrorMessage(null);
      setNoticeMessage(null);
      setSelectedSavedConnectionId(null);
      setIsConnecting(true);

      const submittedRequest = request;
      setRequest((current) => ({ ...current, password: "" }));

      try {
        await connect(submittedRequest);
      } catch (error) {
        setErrorMessage(normalizeIpcError(error));
      } finally {
        setIsConnecting(false);
      }
    },
    [connect, request],
  );

  const handleSaveConnection = useCallback(async () => {
    if (connected || isBusy || !formRef.current?.reportValidity()) {
      return;
    }

    setErrorMessage(null);
    setNoticeMessage(null);
    setIsSavingConnection(true);
    try {
      await saveOracleConnection(request);
      setRequest((current) => ({ ...current, password: "" }));
      setSelectedSavedConnectionId(null);
      setNoticeMessage("Conexão salva; nenhuma conexão foi iniciada.");
      await loadSavedConnections();
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsSavingConnection(false);
    }
  }, [connected, isBusy, loadSavedConnections, request]);

  const handleConnectSaved = useCallback(
    async (saved: SavedOracleConnection) => {
      if (connected || isBusy) {
        return;
      }

      setErrorMessage(null);
      setNoticeMessage(null);
      setSelectedSavedConnectionId(saved.id);
      setRequest({
        username: saved.username,
        password: "",
        serverIp: saved.serverIp,
      });
      setIsConnectingSaved(true);

      try {
        await connectSaved(saved.id);
      } catch (error) {
        setSelectedSavedConnectionId(null);
        setErrorMessage(normalizeIpcError(error));
      } finally {
        setIsConnectingSaved(false);
      }
    },
    [connectSaved, connected, isBusy],
  );

  const confirmDeleteSavedConnection = useCallback(async () => {
    if (!connectionToDelete || isBusy) {
      return;
    }

    setErrorMessage(null);
    setNoticeMessage(null);
    setIsDeletingConnection(true);
    try {
      await deleteSavedOracleConnection(connectionToDelete.id);
      setSavedConnections((current) =>
        current.filter((saved) => saved.id !== connectionToDelete.id),
      );
      if (selectedSavedConnectionId === connectionToDelete.id) {
        setSelectedSavedConnectionId(null);
      }
      setNoticeMessage(
        "Conexão salva removida. Nenhuma sessão Oracle ativa foi desconectada.",
      );
      setConnectionToDelete(null);
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsDeletingConnection(false);
    }
  }, [connectionToDelete, isBusy, selectedSavedConnectionId]);

  const handleDisconnect = useCallback(async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      await disconnect();
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    }
  }, [disconnect]);

  const handleLoadProducts = useCallback(async () => {
    setErrorMessage(null);
    setIsLoadingProducts(true);
    try {
      await loadActiveProducts();
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsLoadingProducts(false);
    }
  }, [loadActiveProducts]);

  return (
    <section aria-labelledby="oracle-title" className="space-y-4">
      <header className="space-y-2">
        <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
          Dados / Oracle
        </p>
        <h1
          className="text-2xl font-semibold tracking-[-0.04em] sm:text-3xl"
          id="oracle-title"
        >
          Conectar a um servidor Oracle
        </h1>
        <p className="max-w-3xl text-sm leading-5 text-muted-foreground">
          Informe usuário, senha e IP. Porta 1521 e serviço ORCL são automáticos.
          A senha só fica salva se você escolher “Salvar conexão”.
        </p>
      </header>

      <Card size="sm">
        <CardHeader>
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-4">
            <div className="min-w-0 space-y-1">
              <CardTitle>Dados de acesso</CardTitle>
              <CardDescription>
                Conexões salvas são protegidas pela sua conta do Windows.
              </CardDescription>
            </div>
            <Badge
              className="h-auto max-w-full shrink items-start justify-start gap-1.5 py-1 text-left leading-4 whitespace-normal"
              variant={connected ? "default" : "outline"}
            >
              <Database aria-hidden="true" className="mt-1 shrink-0" />
              <span className="min-w-0 break-words">
                {connected
                  ? `Conectado · Oracle ${connection.serverVersion} · Schema ${connection.schema}`
                  : "Desconectado"}
              </span>
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <section
            aria-label="Conexões salvas"
            className="mb-4 space-y-2.5 border-b pb-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Conexões salvas</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Selecione uma para conectar automaticamente.
                </p>
              </div>
              {isLoadingSavedConnections ? (
                <span
                  aria-live="polite"
                  className="text-xs text-muted-foreground"
                  role="status"
                >
                  Carregando…
                </span>
              ) : null}
            </div>
            {savedConnections.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {savedConnections.map((saved) => (
                  <li className="flex items-center gap-2" key={saved.id}>
                    <Button
                      aria-label={`Conectar como ${saved.username} — IP do servidor ${saved.serverIp}`}
                      className="h-auto min-h-9 flex-1 justify-start gap-2 whitespace-normal px-3 py-1.5 text-left text-xs"
                      disabled={connected || isBusy}
                      onClick={() => void handleConnectSaved(saved)}
                      type="button"
                      variant={
                        selectedSavedConnectionId === saved.id
                          ? "secondary"
                          : "outline"
                      }
                    >
                      <Database aria-hidden="true" />
                      <span>
                        <span className="block font-medium">
                          Conectar como {saved.username}
                        </span>
                        <span className="block text-xs opacity-75">
                          IP do servidor {saved.serverIp}
                        </span>
                      </span>
                    </Button>
                    <Button
                      aria-label={`Remover conexão salva de ${saved.username} — IP do servidor ${saved.serverIp}`}
                      disabled={isBusy}
                      onClick={() => setConnectionToDelete(saved)}
                      size="icon-sm"
                      type="button"
                      variant="outline"
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : isLoadingSavedConnections ? null : (
              <p className="rounded-[var(--radius-surface)] border border-dashed px-3 py-2 text-xs text-muted-foreground">
                Nenhuma conexão salva. Escolha “Salvar conexão” para reutilizar
                os dados neste computador.
              </p>
            )}
            {connected ? (
              <p className="text-[11px] text-muted-foreground">
                Desconecte-se do Oracle antes de trocar para outra conexão salva.
              </p>
            ) : null}
          </section>

          <form
            className="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
            onSubmit={(event) => void handleConnect(event)}
            ref={formRef}
          >
            <label className="space-y-1 text-xs font-medium">
              Usuário Oracle
              <input
                autoComplete="username"
                className="h-9 w-full rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                disabled={connected || isBusy}
                onChange={(event) =>
                  updateRequest(
                    "username",
                    event.currentTarget.value.toUpperCase(),
                  )
                }
                required
                value={request.username}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              Senha Oracle
              <input
                autoComplete="new-password"
                className="h-9 w-full rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                disabled={connected || isBusy}
                onChange={(event) =>
                  updateRequest(
                    "password",
                    event.currentTarget.value.toUpperCase(),
                  )
                }
                required
                type="password"
                placeholder={
                  selectedSavedConnectionId
                    ? "Senha salva com segurança"
                    : "Digite a senha Oracle"
                }
                value={request.password}
              />
            </label>
            <label className="space-y-1 text-xs font-medium md:col-span-2 xl:col-span-1">
              IP do servidor
              <input
                autoComplete="off"
                className="technical-label h-9 w-full rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                disabled={connected || isBusy}
                onChange={(event) =>
                  updateRequest("serverIp", event.currentTarget.value)
                }
                inputMode="decimal"
                maxLength={15}
                pattern={IPV4_PATTERN}
                placeholder="192.168.0.206"
                required
                title="Informe um endereço IPv4 válido, por exemplo 192.168.0.206."
                value={request.serverIp}
              />
            </label>
            <div className="flex flex-wrap gap-2 md:col-span-2 xl:col-span-3">
              {connected ? (
                <Button
                  className="border-destructive bg-destructive font-semibold text-destructive-foreground shadow-sm hover:bg-destructive/90 dark:bg-destructive dark:hover:bg-destructive/90"
                  onClick={() => void handleDisconnect()}
                  size="sm"
                  type="button"
                  variant="destructive"
                >
                  <Unplug aria-hidden="true" />
                  Desconectar
                </Button>
              ) : (
                <>
                  <Button disabled={isBusy} size="sm" type="submit">
                  {isConnecting ? "Conectando…" : "Conectar Oracle"}
                  </Button>
                  <Button
                    disabled={
                      isBusy ||
                      !request.username ||
                      !request.password ||
                      !request.serverIp
                    }
                    onClick={() => void handleSaveConnection()}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    <Save aria-hidden="true" />
                    {isSavingConnection ? "Salvando…" : "Salvar conexão"}
                  </Button>
                </>
              )}
              <Button
                disabled={!connected || isBusy || isLoadingProducts}
                onClick={() => void handleLoadProducts()}
                size="sm"
                type="button"
                variant="outline"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={isLoadingProducts ? "animate-spin motion-reduce:animate-none" : ""}
                />
                {isLoadingProducts ? "Consultando…" : "Consultar produtos ativos"}
              </Button>
            </div>
          </form>

          {errorMessage ? (
            <p aria-live="assertive" className="mt-3 text-sm text-destructive" role="alert">
              {errorMessage}
            </p>
          ) : null}
          {noticeMessage ? (
            <p aria-live="polite" className="mt-3 text-sm text-primary" role="status">
              {noticeMessage}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {connectionToDelete ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4">
          <div
            aria-labelledby="remove-saved-connection-title"
            aria-modal="true"
            className="w-full max-w-md rounded-[var(--radius-surface)] border bg-card p-6 text-card-foreground shadow-xl"
            role="alertdialog"
          >
            <h2
              className="text-lg font-semibold"
              id="remove-saved-connection-title"
            >
              Remover conexão salva de {connectionToDelete.username} —{" "}
              {connectionToDelete.serverIp}
            </h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Isso removerá as credenciais salvas neste computador. Não excluirá
              o usuário Oracle nem desconectará nenhuma sessão Oracle ativa.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <Button
                onClick={() => setConnectionToDelete(null)}
                type="button"
                variant="outline"
              >
                Cancelar
              </Button>
              <Button
                disabled={isDeletingConnection}
                onClick={() => void confirmDeleteSavedConnection()}
                type="button"
                variant="destructive"
              >
                {isDeletingConnection ? "Removendo…" : "Remover conexão salva"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <Card size="sm">
        <CardHeader>
          <CardTitle>Produtos ativos</CardTitle>
          <CardDescription>
            Prévia somente leitura, limitada a 50 produtos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {products.length > 0 ? (
            <DataGrid
              aria-label="Produtos ativos"
              className="min-w-[620px]"
            >
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="font-medium" scope="col">Produto ID</th>
                    <th className="font-medium" scope="col">Nome</th>
                    <th className="text-right font-medium" scope="col">Custo</th>
                    <th className="text-right font-medium" scope="col">Preço</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((product, index) => (
                    <tr
                      key={`${product.productId ?? "produto"}-${index}`}
                    >
                      <td className="technical-label">
                        {product.productId ?? "—"}
                      </td>
                      <td>{product.name ?? "—"}</td>
                      <td className="technical-label text-right">
                        {product.purchaseCost ?? "—"}
                      </td>
                      <td className="technical-label text-right">
                        {product.price ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
            </DataGrid>
          ) : (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed p-4 text-sm text-muted-foreground"
              role="status"
            >
              {!connected
                ? "Estabeleça uma conexão Oracle para consultar produtos."
                : productsLoaded
                  ? "Nenhum produto ativo foi encontrado."
                  : "Consulte para visualizar produtos ativos."}
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
