import {
  Fragment,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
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
import {
  createOracleUser,
  dropOracleUser,
  getDbaUsers,
  killOracleSession,
} from "@/infrastructure/tauri/commands";
import type {
  CreateOracleUserResponse,
  DbaUser,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { ConfirmDialog } from "./components/ConfirmDialog";
import type {
  UserDeletionProgress,
  UserDeletionStepStatus,
} from "./components/UserDeletionProgressDialog";

const CreateOracleUserDialog = lazy(() =>
  import("./components/CreateOracleUserDialog").then((module) => ({
    default: module.CreateOracleUserDialog,
  })),
);

const UserDeletionProgressDialog = lazy(() =>
  import("./components/UserDeletionProgressDialog").then((module) => ({
    default: module.UserDeletionProgressDialog,
  })),
);

type DialogStep = "none" | "delete" | "sessions" | "kill-session";

interface KillSessionTarget {
  username: string;
  sid: number;
  serial: number;
}

interface CreateUserNotice {
  tone: "success" | "warning";
  message: string;
}

type UserSortColumn =
  | "username"
  | "creationDate"
  | "lastLogin"
  | "daysWithoutLogin"
  | "sizeGb"
  | "sessions";

type UserSortDirection = "asc" | "desc";

interface UserSort {
  column: UserSortColumn;
  direction: UserSortDirection;
}

function parseUserDate(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  return Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
}

function parseUserNumber(value: string | null): number | null {
  if (!value?.trim()) {
    return null;
  }
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function getNumericUserSortValue(
  user: DbaUser,
  column: UserSortColumn,
): number | null {
  switch (column) {
    case "creationDate":
      return parseUserDate(user.creationDate);
    case "lastLogin":
      return parseUserDate(user.lastLogin);
    case "daysWithoutLogin":
      return parseUserNumber(user.daysWithoutLogin);
    case "sizeGb":
      return parseUserNumber(user.sizeGb);
    default:
      return null;
  }
}

function compareDbaUsers(
  left: DbaUser,
  right: DbaUser,
  sort: UserSort,
): number {
  let comparison: number;

  if (sort.column === "username") {
    comparison = left.username.localeCompare(right.username, "pt-BR");
  } else if (sort.column === "sessions") {
    comparison = left.activeSessions.length - right.activeSessions.length;
  } else {
    const leftValue = getNumericUserSortValue(left, sort.column);
    const rightValue = getNumericUserSortValue(right, sort.column);
    if (leftValue === null && rightValue === null) {
      comparison = 0;
    } else if (leftValue === null) {
      return 1;
    } else if (rightValue === null) {
      return -1;
    } else {
      comparison = leftValue - rightValue;
    }
  }

  if (comparison !== 0) {
    return sort.direction === "asc" ? comparison : -comparison;
  }
  return left.username.localeCompare(right.username, "pt-BR");
}

interface SortableColumnHeaderProps {
  align?: "left" | "right";
  column: UserSortColumn;
  label: string;
  onSort: (column: UserSortColumn) => void;
  sort: UserSort;
}

function SortableColumnHeader({
  align = "left",
  column,
  label,
  onSort,
  sort,
}: SortableColumnHeaderProps) {
  const active = sort.column === column;

  return (
    <th
      aria-sort={
        active
          ? sort.direction === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
      className={align === "right" ? "text-right font-medium" : "font-medium"}
      scope="col"
    >
      <button
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] px-1 py-0.5 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={() => onSort(column)}
        type="button"
      >
        {label}
        {active ? (
          sort.direction === "asc" ? (
            <ArrowUp aria-hidden="true" className="size-3.5" />
          ) : (
            <ArrowDown aria-hidden="true" className="size-3.5" />
          )
        ) : (
          <ChevronsUpDown
            aria-hidden="true"
            className="size-3.5 opacity-60"
          />
        )}
      </button>
    </th>
  );
}

export function DbaUsersPage() {
  const connection = useOracleSessionStore((state) => state.connection);
  const [users, setUsers] = useState<DbaUser[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createUserNotice, setCreateUserNotice] =
    useState<CreateUserNotice | null>(null);
  const [selectedUser, setSelectedUser] = useState<DbaUser | null>(null);
  const [isCreateUserDialogOpen, setIsCreateUserDialogOpen] = useState(false);
  const [step, setStep] = useState<DialogStep>("none");
  const [expandedUsername, setExpandedUsername] = useState<string | null>(null);
  const [sort, setSort] = useState<UserSort>({
    column: "username",
    direction: "asc",
  });
  const [selectedSession, setSelectedSession] =
    useState<KillSessionTarget | null>(null);
  const [isKillingSession, setIsKillingSession] = useState(false);
  const [deletionProgress, setDeletionProgress] =
    useState<UserDeletionProgress | null>(null);
  const deletionCancelRequested = useRef(false);

  const loadUsers = useCallback(async () => {
    if (!connection) {
      setUsers([]);
      return;
    }

    setIsLoading(true);
    try {
      const refreshedUsers = await getDbaUsers();
      setUsers(refreshedUsers);
      setCreateUserNotice(null);
      setExpandedUsername((current) =>
        current &&
        refreshedUsers.some(
          (user) =>
            user.username === current && user.activeSessions.length > 0,
        )
          ? current
          : null,
      );
      setErrorMessage(null);
    } catch (error) {
      setUsers([]);
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsLoading(false);
    }
  }, [connection]);

  const handleCreateOracleUser = useCallback(
    async (username: string): Promise<CreateOracleUserResponse> => {
      setCreateUserNotice(null);
      setErrorMessage(null);

      let result: CreateOracleUserResponse;
      try {
        result = await createOracleUser({ username });
      } catch (error) {
        try {
          setUsers(await getDbaUsers());
        } catch {
          // Keep the original creation diagnostic visible in the dialog.
        }
        throw error;
      }

      let refreshFailed = false;
      try {
        setUsers(await getDbaUsers());
        setErrorMessage(null);
      } catch {
        refreshFailed = true;
      }

      const noticeParts = [`Usuário ${result.username} criado com sucesso.`];
      if (refreshFailed) {
        noticeParts.push(
          "Não foi possível atualizar a lista; use Atualizar para conferir.",
        );
      }
      if (result.auditWarning) {
        noticeParts.push(
          "A última etapa de auditoria não foi confirmada.",
        );
      }
      setCreateUserNotice({
        tone: refreshFailed || result.auditWarning ? "warning" : "success",
        message: noticeParts.join(" "),
      });

      return result;
    },
    [],
  );

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const requestDrop = useCallback(
    async (killSessions: boolean) => {
      const userToDelete = selectedUser;
      if (!userToDelete) {
        return;
      }

      const sessions = killSessions ? userToDelete.activeSessions : [];
      deletionCancelRequested.current = false;
      const steps: UserDeletionProgress["steps"] = [
        {
          id: "sessions",
          title: "Sessões abertas",
          description:
            sessions.length === 0
              ? "Nenhuma sessão ativa precisa ser encerrada."
              : `${sessions.length} sessão(ões) identificada(s) e colocada(s) na fila.`,
          status: "complete",
        },
        ...sessions.map((session) => ({
          id: `session-${session.sid}-${session.serial}`,
          title: `Encerrar sessão SID ${session.sid} · SERIAL ${session.serial}`,
          description: [
            session.username ?? userToDelete.username,
            session.status ? `Status ${session.status}` : null,
            session.program,
            session.logonTime,
          ]
            .filter(Boolean)
            .join(" · "),
          status: "pending" as const,
        })),
        {
          id: "drop-user",
          title: `Excluir usuário ${userToDelete.username}`,
          description: "Remover o usuário Oracle e os objetos associados.",
          status: "pending",
        },
      ];

      setDeletionProgress({
        username: userToDelete.username,
        steps,
        status: "running",
      });
      setErrorMessage(null);
      setSelectedUser(null);
      setStep("none");

      const updateStep = (
        stepId: string,
        status: UserDeletionStepStatus,
        errorMessage?: string,
      ) => {
        setDeletionProgress((current) =>
          current
            ? {
                ...current,
                status: status === "failed" ? "failed" : current.status,
                steps: current.steps.map((step) => {
                  if (step.id !== stepId) {
                    return step;
                  }

                  const updatedStep = { ...step, status };
                  if (errorMessage !== undefined) {
                    updatedStep.errorMessage = errorMessage;
                  } else {
                    delete updatedStep.errorMessage;
                  }
                  return updatedStep;
                }),
              }
          : current,
        );
      };

      const interruptRemainingSteps = () => {
        setDeletionProgress((current) =>
          current
            ? {
                ...current,
                status: "cancelled",
                steps: current.steps.map((progressStep) =>
                  progressStep.status === "pending"
                    ? { ...progressStep, status: "cancelled" }
                    : progressStep,
                ),
              }
            : current,
        );
      };

      for (const session of sessions) {
        if (deletionCancelRequested.current) {
          interruptRemainingSteps();
          await loadUsers();
          return;
        }

        const stepId = `session-${session.sid}-${session.serial}`;
        updateStep(stepId, "active");

        try {
          await killOracleSession({
            username: userToDelete.username,
            sid: session.sid,
            serial: session.serial,
          });
          updateStep(stepId, "complete");
        } catch (error) {
          const message = normalizeIpcError(error);
          updateStep(stepId, "failed", message);
          await loadUsers();
          return;
        }

        if (deletionCancelRequested.current) {
          interruptRemainingSteps();
          await loadUsers();
          return;
        }
      }

      if (deletionCancelRequested.current) {
        interruptRemainingSteps();
        await loadUsers();
        return;
      }

      updateStep("drop-user", "active");
      try {
        await dropOracleUser({
          username: userToDelete.username,
          killSessions: false,
        });
      } catch (error) {
        const message = normalizeIpcError(error);
        updateStep("drop-user", "failed", message);
        await loadUsers();
        return;
      }

      updateStep("drop-user", "complete");
      setDeletionProgress((current) =>
        current ? { ...current, status: "complete" } : current,
      );
      await loadUsers();
    },
    [loadUsers, selectedUser],
  );

  const handleFirstConfirm = useCallback(() => {
    if (!selectedUser) {
      return;
    }

    if (selectedUser.activeSessions.length > 0) {
      setStep("sessions");
      return;
    }

    void requestDrop(false);
  }, [requestDrop, selectedUser]);

  const cancelDialog = useCallback(() => {
    setSelectedUser(null);
    setSelectedSession(null);
    setStep("none");
  }, []);

  const closeDeletionProgress = useCallback(() => {
    setDeletionProgress((current) =>
      current?.status === "running" || current?.status === "cancelling"
        ? current
        : null,
    );
  }, []);

  const requestDeletionCancel = useCallback(() => {
    if (deletionCancelRequested.current) {
      return;
    }

    deletionCancelRequested.current = true;
    setDeletionProgress((current) =>
      current?.status === "running"
        ? { ...current, status: "cancelling" }
        : current,
    );
  }, []);

  const handleKillSession = useCallback(async () => {
    if (!selectedSession || isKillingSession) {
      return;
    }

    setIsKillingSession(true);
    setStep("none");
    try {
      await killOracleSession(selectedSession);
      setSelectedSession(null);
      setErrorMessage(null);
      await loadUsers();
    } catch (error) {
      const message = normalizeIpcError(error);
      setSelectedSession(null);
      await loadUsers();
      setErrorMessage(message);
    } finally {
      setIsKillingSession(false);
    }
  }, [isKillingSession, loadUsers, selectedSession]);

  const closeCreateUserDialog = useCallback(() => {
    setIsCreateUserDialogOpen(false);
  }, []);

  const sortedUsers = useMemo(
    () => [...users].sort((left, right) => compareDbaUsers(left, right, sort)),
    [sort, users],
  );

  const handleSort = useCallback((column: UserSortColumn) => {
    setSort((current) =>
      current.column === column
        ? {
            column,
            direction: current.direction === "asc" ? "desc" : "asc",
          }
        : { column, direction: "asc" },
    );
  }, []);

  const connected = connection !== null;

  return (
    <section aria-labelledby="dba-title" className="space-y-7">
      <header className="space-y-3">
        <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
          Dados / Conexão Oracle / Usuários Oracle
        </p>
        <h1
          className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
          id="dba-title"
        >
          Usuários Oracle
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Usuários com tablespace padrão DADOS. A exclusão é irreversível e
          remove todos os objetos do usuário.
        </p>
      </header>

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <CardTitle>Usuários Oracle</CardTitle>
              <CardDescription>
                Criação e exclusão usam comandos fixos e validados no backend.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge className="gap-1.5" variant={connected ? "default" : "outline"}>
                <ShieldCheck aria-hidden="true" />
                {connected ? "Oracle conectado" : "Oracle desconectado"}
              </Badge>
              <Button
                disabled={
                  !connected ||
                  isLoading ||
                  isKillingSession ||
                  deletionProgress !== null
                }
                onClick={() => {
                  setCreateUserNotice(null);
                  setErrorMessage(null);
                  setIsCreateUserDialogOpen(true);
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                Criar usuário
              </Button>
              <Button
                disabled={!connected || isLoading || isKillingSession}
                onClick={() => void loadUsers()}
                size="sm"
                type="button"
                variant="outline"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={isLoading ? "animate-spin motion-reduce:animate-none" : undefined}
                />
                Atualizar
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {createUserNotice ? (
            <p
              aria-live="polite"
              className={`mb-4 rounded-[var(--radius-control)] border border-border bg-muted/40 px-3 py-2.5 text-sm leading-5 ${
                createUserNotice.tone === "success"
                  ? "text-primary"
                  : "text-muted-foreground"
              }`}
              role="status"
            >
              {createUserNotice.message}
            </p>
          ) : null}
          {errorMessage ? (
            <p aria-live="assertive" className="mb-4 text-sm text-destructive" role="alert">
              {errorMessage}
            </p>
          ) : null}

          {users.length > 0 ? (
            <DataGrid
              aria-label="Usuários Oracle"
              className="min-w-[920px]"
            >
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <SortableColumnHeader
                      column="username"
                      label="Usuário"
                      onSort={handleSort}
                      sort={sort}
                    />
                    <SortableColumnHeader
                      column="creationDate"
                      label="Data Criação"
                      onSort={handleSort}
                      sort={sort}
                    />
                    <SortableColumnHeader
                      column="lastLogin"
                      label="Último Login"
                      onSort={handleSort}
                      sort={sort}
                    />
                    <SortableColumnHeader
                      align="right"
                      column="daysWithoutLogin"
                      label="Dias Sem Login"
                      onSort={handleSort}
                      sort={sort}
                    />
                    <SortableColumnHeader
                      align="right"
                      column="sizeGb"
                      label="Tamanho GB"
                      onSort={handleSort}
                      sort={sort}
                    />
                    <SortableColumnHeader
                      column="sessions"
                      label="Sessões"
                      onSort={handleSort}
                      sort={sort}
                    />
                    <th className="text-right font-medium" scope="col">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedUsers.map((user, index) => {
                    const selected = selectedUser?.username === user.username;
                    const sessionsExpanded = expandedUsername === user.username;
                    const sessionDetailsId = `dba-sessions-${index}`;

                    return (
                      <Fragment key={user.username}>
                        <tr aria-selected={selected}>
                          <td className="technical-label">{user.username}</td>
                          <td>{user.creationDate ?? "—"}</td>
                          <td>{user.lastLogin ?? "—"}</td>
                          <td className="technical-label text-right">
                            {user.daysWithoutLogin ?? "—"}
                          </td>
                          <td className="technical-label text-right">
                            {user.sizeGb ?? "—"}
                          </td>
                          <td>
                            <div className="flex items-center gap-2">
                              {user.activeSessions.length > 0 ? (
                                <Badge variant="outline">
                                  {user.activeSessions.length}{" "}
                                  {user.activeSessions.length === 1
                                    ? "sessão"
                                    : "sessões"}
                                </Badge>
                              ) : (
                                <span>—</span>
                              )}
                              <Button
                                aria-controls={sessionDetailsId}
                                aria-expanded={sessionsExpanded}
                                aria-label={`${sessionsExpanded ? "Ocultar" : "Ver"} sessões do usuário ${user.username}`}
                                disabled={
                                  !connected ||
                                  user.activeSessions.length === 0 ||
                                  isLoading ||
                                  isKillingSession
                                }
                                onClick={() =>
                                  setExpandedUsername((current) =>
                                    current === user.username
                                      ? null
                                      : user.username,
                                  )
                                }
                                size="icon-sm"
                                type="button"
                                variant={sessionsExpanded ? "secondary" : "outline"}
                              >
                                {sessionsExpanded ? (
                                  <EyeOff aria-hidden="true" />
                                ) : (
                                  <Eye aria-hidden="true" />
                                )}
                              </Button>
                            </div>
                          </td>
                          <td className="text-right">
                            <Button
                              aria-label={`Excluir usuário ${user.username}`}
                              disabled={!connected || isKillingSession}
                              onClick={() => {
                                setErrorMessage(null);
                                setSelectedUser(user);
                                setStep("delete");
                              }}
                              size="icon-sm"
                              type="button"
                              variant="outline"
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                        <tr hidden={!sessionsExpanded}>
                          <td className="bg-muted/30 p-3" colSpan={7}>
                            <DataGrid
                              aria-label={`Sessões ativas de ${user.username}`}
                              className="session-grid"
                              id={sessionDetailsId}
                            >
                              <thead>
                                <tr className="text-xs text-muted-foreground">
                                  <th className="font-medium" scope="col">SID</th>
                                  <th className="font-medium" scope="col">SERIAL</th>
                                  <th className="font-medium" scope="col">USERNAME</th>
                                  <th className="font-medium" scope="col">STATUS</th>
                                  <th
                                    className="font-medium"
                                    data-session-column="osUser"
                                    scope="col"
                                  >
                                    OSUSER
                                  </th>
                                  <th
                                    className="font-medium"
                                    data-session-column="terminal"
                                    scope="col"
                                  >
                                    TERMINAL
                                  </th>
                                  <th
                                    className="font-medium"
                                    data-session-column="program"
                                    scope="col"
                                  >
                                    PROGRAM
                                  </th>
                                  <th
                                    className="font-medium"
                                    data-session-column="module"
                                    scope="col"
                                  >
                                    MODULE
                                  </th>
                                  <th className="font-medium" scope="col">LOGON_TIME</th>
                                  <th className="text-right font-medium" scope="col">KILL</th>
                                </tr>
                              </thead>
                              <tbody>
                                {user.activeSessions.map((session) => (
                                  <tr key={`${session.sid}-${session.serial}`}>
                                    <td className="technical-label">{session.sid}</td>
                                    <td className="technical-label">{session.serial}</td>
                                    <td>{session.username ?? "—"}</td>
                                    <td>{session.status ?? "—"}</td>
                                    <td data-session-column="osUser">
                                      {session.osUser ?? "—"}
                                    </td>
                                    <td data-session-column="terminal">
                                      {session.terminal ?? "—"}
                                    </td>
                                    <td data-session-column="program">
                                      {session.program ?? "—"}
                                    </td>
                                    <td data-session-column="module">
                                      {session.module ?? "—"}
                                    </td>
                                    <td className="whitespace-nowrap">
                                      {session.logonTime ?? "—"}
                                    </td>
                                    <td className="text-right">
                                      <Button
                                        aria-label={`Encerrar sessão ${session.sid} do usuário ${user.username}`}
                                        disabled={
                                          !connected ||
                                          isLoading ||
                                          isKillingSession
                                        }
                                        onClick={() => {
                                          setErrorMessage(null);
                                          setSelectedSession({
                                            username: user.username,
                                            sid: session.sid,
                                            serial: session.serial,
                                          });
                                          setStep("kill-session");
                                        }}
                                        size="sm"
                                        type="button"
                                        variant="destructive"
                                      >
                                        Remover
                                      </Button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </DataGrid>
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
            </DataGrid>
          ) : (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
              role="status"
            >
              {connected
                ? "Nenhum usuário encontrado para o filtro configurado."
                : "Conecte-se ao Oracle para consultar usuários."}
            </p>
          )}
        </CardContent>
      </Card>

      {step === "delete" && selectedUser ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Excluir"
          description="Esta ação é irreversível e removerá todos os objetos pertencentes ao usuário."
          onCancel={cancelDialog}
          onConfirm={handleFirstConfirm}
          title={`Excluir usuário ${selectedUser.username}`}
        />
      ) : null}

      {step === "sessions" && selectedUser ? (
        <ConfirmDialog
          cancelLabel="Não"
          confirmLabel="Sim"
          description={`O usuário possui ${selectedUser.activeSessions.length} sessão(ões) ativa(s). Deseja encerrar todas as sessões e continuar com a exclusão?`}
          onCancel={cancelDialog}
          onConfirm={() => void requestDrop(true)}
          title={`Encerrar sessões ativas de ${selectedUser.username}`}
        />
      ) : null}

      {step === "kill-session" && selectedSession ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Encerrar sessão"
          description={`A sessão SID ${selectedSession.sid}, serial ${selectedSession.serial}, será encerrada imediatamente. Isso pode interromper trabalho não salvo.`}
          onCancel={cancelDialog}
          onConfirm={() => void handleKillSession()}
          title={`Encerrar sessão de ${selectedSession.username}`}
        />
      ) : null}

      {isCreateUserDialogOpen ? (
        <Suspense
          fallback={
            <div
              aria-busy="true"
              className="fixed inset-0 z-[60] grid place-items-center bg-foreground/50 p-4"
              role="status"
            >
              <p className="rounded-[var(--radius-surface)] border border-border bg-card px-5 py-4 text-sm text-muted-foreground shadow-lg">
                Preparando formulário…
              </p>
            </div>
          }
        >
          <CreateOracleUserDialog
            onClose={closeCreateUserDialog}
            onCreateUser={handleCreateOracleUser}
            users={users}
          />
        </Suspense>
      ) : null}

      {deletionProgress ? (
        <Suspense
          fallback={
            <div
              aria-busy="true"
              className="fixed inset-0 z-[80] grid place-items-center bg-foreground/50 p-4"
              role="status"
            >
              <div className="flex items-center gap-3 rounded-[var(--radius-surface)] border border-border bg-card px-5 py-4 text-card-foreground shadow-lg">
                <RefreshCw
                  aria-hidden="true"
                  className="size-5 animate-spin text-primary motion-reduce:animate-none"
                />
                <span className="text-sm text-muted-foreground">
                  Preparando etapas da exclusão…
                </span>
              </div>
            </div>
          }
        >
          <UserDeletionProgressDialog
            canCancel={
              deletionProgress.status === "running" &&
              deletionProgress.steps.some(
                (progressStep) =>
                  progressStep.status === "active" &&
                  progressStep.id.startsWith("session-"),
              )
            }
            onCancel={requestDeletionCancel}
            onClose={closeDeletionProgress}
            progress={deletionProgress}
          />
        </Suspense>
      ) : null}

      {isKillingSession ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Encerrando sessão Oracle…
        </p>
      ) : null}
    </section>
  );
}
