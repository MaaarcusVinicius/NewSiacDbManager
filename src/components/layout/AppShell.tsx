import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { MouseEvent, PropsWithChildren } from "react";
import {
  faFacebookF,
  faInstagram,
  faLinkedinIn,
} from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Globe2,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExitConfirmationDialog } from "@/components/layout/ExitConfirmationDialog";
import { Separator } from "@/components/ui/separator";
import { ThemeToggle } from "@/features/appearance/ThemeToggle";
import { appRoutes, type AppView } from "@/app/routes";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { useToastStore } from "@/stores/toast-store";
import {
  cancelAllBackupRestoreJobs,
  listBackupRestoreJobs,
  type BackupRestoreJobSnapshot,
} from "@/infrastructure/tauri/commands";

const EXIT_POLL_INTERVAL_MS = 250;
const EXIT_POLL_TIMEOUT_MS = 30_000;

const SIDEBAR_COLLAPSED_STORAGE_KEY = "new-siac-db-manager.sidebar-collapsed";

function readSidebarCollapsedPreference(): boolean {
  try {
    return (
      window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true"
    );
  } catch {
    return false;
  }
}

interface ExitJobAssessment {
  cancellable: BackupRestoreJobSnapshot[];
  unconfirmedDataPump: BackupRestoreJobSnapshot[];
  unconfirmedClassic: BackupRestoreJobSnapshot[];
}

function assessJobsForExit(
  jobs: BackupRestoreJobSnapshot[],
): ExitJobAssessment {
  const cancellable: BackupRestoreJobSnapshot[] = [];
  const unconfirmedDataPump: BackupRestoreJobSnapshot[] = [];
  const unconfirmedClassic: BackupRestoreJobSnapshot[] = [];
  for (const job of jobs) {
    if (
      job.state === "starting" ||
      job.state === "running" ||
      job.state === "cancellation_requested"
    ) {
      cancellable.push(job);
    } else if (job.state === "outcome_unconfirmed") {
      if (job.mode === "data_pump") {
        unconfirmedDataPump.push(job);
      } else {
        unconfirmedClassic.push(job);
      }
    }
  }
  return { cancellable, unconfirmedDataPump, unconfirmedClassic };
}

function describeJobsForExit(jobs: BackupRestoreJobSnapshot[]): string {
  return jobs
    .map((job) => `${job.jobId} (${job.state}, ${job.mode})`)
    .join(", ");
}

function activeJobsWarning(jobs: BackupRestoreJobSnapshot[]): string | null {
  const assessment = assessJobsForExit(jobs);
  const active = [
    ...assessment.cancellable,
    ...assessment.unconfirmedDataPump,
    ...assessment.unconfirmedClassic,
  ];
  if (active.length === 0) {
    return null;
  }
  return `Existem ${active.length} job(s) ativo(s) de backup/restauração: ${describeJobsForExit(active)}. Ao confirmar, o app solicitará cancelamento e aguardará o estado final antes de fechar.`;
}

const footerLinks = [
  {
    label: "Site SIAC Sistemas",
    href: "https://www.siacsistemas.com.br/",
    platform: "website",
    icon: <Globe2 aria-hidden="true" className="size-4" />,
  },
  {
    label: "Instagram SIAC Sistemas",
    href: "https://www.instagram.com/siacsistemas/",
    platform: "instagram",
    icon: (
      <FontAwesomeIcon
        aria-hidden="true"
        className="size-4"
        icon={faInstagram}
      />
    ),
  },
  {
    label: "LinkedIn Grupo SIAC",
    href: "https://www.linkedin.com/company/grupo-siac/",
    platform: "linkedin",
    icon: (
      <FontAwesomeIcon
        aria-hidden="true"
        className="size-4"
        icon={faLinkedinIn}
      />
    ),
  },
  {
    label: "Facebook SIAC Sistemas",
    href: "https://www.facebook.com/siacsistemas",
    platform: "facebook",
    icon: (
      <FontAwesomeIcon
        aria-hidden="true"
        className="size-4"
        icon={faFacebookF}
      />
    ),
  },
] as const;

const windowApiPromise = import("@tauri-apps/api/window");

interface AppShellProps extends PropsWithChildren {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
}

export function AppShell({
  activeView,
  onNavigate,
  children,
}: AppShellProps) {
  const activeRoute =
    appRoutes.find((route) => route.id === activeView) ?? appRoutes[0];
  const isBackendBusy = useBackendActivityStore(
    (state) => state.pendingCount > 0,
  );
  const showToast = useToastStore((state) => state.showToast);
  const agendaPasswordDefined = useAgendaAccessStore((state) => state.defined);
  const refreshAgendaPasswordStatus = useAgendaAccessStore(
    (state) => state.refresh,
  );

  // O cadeado da Agenda precisa aparecer já na abertura: consulta o status
  // uma vez ao montar o shell (depois disso, o store é atualizado pelo gate
  // e pelo painel de senha). Falha de consulta mantém o estado atual.
  useEffect(() => {
    if (agendaPasswordDefined === null) {
      void refreshAgendaPasswordStatus().catch(() => undefined);
    }
  }, [agendaPasswordDefined, refreshAgendaPasswordStatus]);
  // Grupo dono da tela ativa: a própria rota pai (quando ela é um grupo) ou
  // o pai da rota filha ativa. Esse grupo começa/abre expandido.
  const activeGroupId =
    "parentId" in activeRoute && activeRoute.parentId !== undefined
      ? activeRoute.parentId
      : appRoutes.some(
          (route) => "parentId" in route && route.parentId === activeRoute.id,
        )
        ? activeRoute.id
        : undefined;
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    readSidebarCollapsedPreference,
  );
  const [expandedGroupIds, setExpandedGroupIds] = useState<ReadonlySet<string>>(
    () => (activeGroupId ? new Set([activeGroupId]) : new Set()),
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SIDEBAR_COLLAPSED_STORAGE_KEY,
        String(isSidebarCollapsed),
      );
    } catch {
      // Sem persistência disponível: o estado continua valendo na sessão.
    }
  }, [isSidebarCollapsed]);

  useEffect(() => {
    if (!activeGroupId) {
      return;
    }
    setExpandedGroupIds((previous) =>
      previous.has(activeGroupId)
        ? previous
        : new Set(previous).add(activeGroupId),
    );
  }, [activeGroupId]);

  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);
  const [exitWarning, setExitWarning] = useState<string | null>(null);
  const [forceCloseAllowed, setForceCloseAllowed] = useState(false);
  const exitInProgress = useRef(false);
  const isOracleConnectionHighlighted = useToastStore((state) =>
    state.toasts.some(
      (toast) => toast.highlightTarget === "oracle-connection",
    ),
  );

  useEffect(() => {
    if (!isTauri()) {
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;

    void windowApiPromise
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().onCloseRequested((event) => {
          event.preventDefault();
          setExitError(null);
          void listBackupRestoreJobs()
            .then((jobs) => {
              setForceCloseAllowed(false);
              setExitWarning(activeJobsWarning(jobs));
            })
            .catch(() => undefined);
          setIsExitDialogOpen(true);
        }),
      )
      .then((stopListening) => {
        if (disposed) {
          stopListening();
        } else {
          unlisten = stopListening;
        }
      })
      .catch(() => {
        showToast({
          title: "Não foi possível preparar a confirmação de saída",
          description:
            "Reinicie o aplicativo para habilitar a confirmação ao fechar.",
          variant: "warning",
          duration: 0,
        });
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [showToast]);

  const handleExitDialogOpenChange = useCallback(
    (open: boolean) => {
      if (isExiting && !open) {
        return;
      }

      setIsExitDialogOpen(open);
      if (!open) {
        setExitError(null);
        setExitWarning(null);
        setForceCloseAllowed(false);
      }
    },
    [isExiting],
  );

  const handleConfirmExit = useCallback(async () => {
    if (exitInProgress.current) {
      return;
    }

    exitInProgress.current = true;
    setIsExiting(true);
    setExitError(null);

    const stopExiting = () => {
      exitInProgress.current = false;
      setIsExiting(false);
    };

    try {
      const destroyWindow = async () => {
        const { getCurrentWindow } = await windowApiPromise;
        await getCurrentWindow().destroy();
      };

      let jobs = await listBackupRestoreJobs().catch(() => null);
      if (jobs === null) {
        stopExiting();
        setExitError(
          "Não foi possível verificar os jobs de backup/restauração. O sistema não será fechado.",
        );
        return;
      }

      let assessment = assessJobsForExit(jobs);

      // Force close is only legitimate when nothing locally cancellable
      // remains; a Data Pump job with an unconfirmed outcome may still be
      // running on the server and the user was warned about that explicitly.
      if (forceCloseAllowed && assessment.cancellable.length === 0) {
        await destroyWindow();
        return;
      }
      if (forceCloseAllowed) {
        setForceCloseAllowed(false);
      }

      if (
        assessment.cancellable.length === 0 &&
        assessment.unconfirmedDataPump.length === 0
      ) {
        await destroyWindow();
        return;
      }

      if (assessment.cancellable.length === 0) {
        setForceCloseAllowed(true);
        setExitWarning(
          `Há ${assessment.unconfirmedDataPump.length} job(s) Data Pump com resultado não confirmado: ${describeJobsForExit(assessment.unconfirmedDataPump)}. Você pode voltar ao app ou fechar mesmo assim; o job remoto pode continuar ativo no servidor.`,
        );
        stopExiting();
        return;
      }

      setExitWarning(
        `Solicitado o cancelamento dos jobs ativos: ${describeJobsForExit(assessment.cancellable)}. Aguardando o estado final antes de fechar...`,
      );
      const cancelled = await cancelAllBackupRestoreJobs().catch(() => null);
      if (cancelled === null) {
        stopExiting();
        setExitError(
          "Não foi possível solicitar o cancelamento dos jobs de backup/restauração. O sistema não será fechado.",
        );
        return;
      }

      const deadline = Date.now() + EXIT_POLL_TIMEOUT_MS;
      for (;;) {
        await new Promise((resolve) =>
          setTimeout(resolve, EXIT_POLL_INTERVAL_MS),
        );
        const current = await listBackupRestoreJobs().catch(() => null);
        if (current === null) {
          stopExiting();
          setExitError(
            "Não foi possível verificar os jobs de backup/restauração. O sistema não será fechado.",
          );
          return;
        }
        jobs = current;
        assessment = assessJobsForExit(jobs);

        if (
          assessment.cancellable.length === 0 &&
          assessment.unconfirmedDataPump.length === 0
        ) {
          await destroyWindow();
          return;
        }
        if (assessment.cancellable.length === 0) {
          setForceCloseAllowed(true);
          setExitWarning(
            `Há ${assessment.unconfirmedDataPump.length} job(s) Data Pump com resultado não confirmado: ${describeJobsForExit(assessment.unconfirmedDataPump)}. Você pode voltar ao app ou fechar mesmo assim; o job remoto pode continuar ativo no servidor.`,
          );
          stopExiting();
          return;
        }
        if (Date.now() >= deadline) {
          setForceCloseAllowed(false);
          setExitWarning(
            `Ainda existem ${assessment.cancellable.length} job(s) ativo(s) após o cancelamento solicitado: ${describeJobsForExit(assessment.cancellable)}. Aguarde o término e tente novamente.`,
          );
          stopExiting();
          return;
        }
        setExitWarning(
          `Aguardando o estado final dos jobs: ${describeJobsForExit(assessment.cancellable)}.`,
        );
      }
    } catch {
      exitInProgress.current = false;
      setIsExiting(false);
      setExitError("Não foi possível fechar o sistema. Tente novamente.");
    }
  }, [forceCloseAllowed]);

  const handleFooterLinkClick = (
    event: MouseEvent<HTMLAnchorElement>,
    href: string,
  ) => {
    event.preventDefault();
    void openUrl(href).catch(() => {
      showToast({
        title: "Não foi possível abrir o link",
        description: "Verifique se há um navegador padrão configurado.",
        variant: "warning",
      });
    });
  };
  const topLevelRoutes = appRoutes.filter(
    (route) => !("parentId" in route) || route.parentId === undefined,
  );
  const childRoutes = (parentId: string) =>
    appRoutes.filter(
      (route) => "parentId" in route && route.parentId === parentId,
    );

  const toggleGroup = (parentId: string) => {
    setExpandedGroupIds((previous) => {
      const next = new Set(previous);
      if (next.has(parentId)) {
        next.delete(parentId);
      } else {
        next.add(parentId);
      }
      return next;
    });
  };

  // Na sidebar retraída, o ícone do pai desretrai e abre o grupo (sem navegar).
  const expandSidebarWithGroup = (parentId: string) => {
    setIsSidebarCollapsed(false);
    setExpandedGroupIds((previous) =>
      previous.has(parentId) ? previous : new Set(previous).add(parentId),
    );
  };

  const handleNavigate = (view: AppView) => {
    if (
      (view === "oracle-dba" || view === "oracle-info") &&
      useOracleSessionStore.getState().connection === null
    ) {
      showToast({
        title: "Conexão Oracle necessária",
        description:
          "Para acessar o DBA Oracle, informe usuário, senha e IP do servidor na tela Conectar a um servidor Oracle.",
        variant: "warning",
        duration: 4500,
        highlightTarget: "oracle-connection",
        action: {
          label: "Abrir Conexão Oracle",
          onClick: () => onNavigate("oracle"),
        },
      });
      return;
    }

    onNavigate(view);
  };

  return (
    <div
      aria-busy={isBackendBusy}
      className="min-h-screen md:flex md:h-dvh md:min-h-0 md:overflow-hidden"
      inert={isBackendBusy || undefined}
    >
      <aside
        aria-label="Navegação do aplicativo"
        className={`app-sidebar relative flex w-full flex-col overflow-hidden text-sidebar-foreground transition-[width] duration-200 ease-out motion-reduce:transition-none md:h-dvh md:shrink-0 ${
          isSidebarCollapsed ? "md:w-[76px]" : "md:w-[252px]"
        }`}
        data-sidebar-state={isSidebarCollapsed ? "collapsed" : "expanded"}
        id="app-sidebar"
      >
        <div aria-hidden="true" className="sidebar-grid pointer-events-none" />

        <div
          className={`relative flex h-[76px] shrink-0 items-center ${
            isSidebarCollapsed ? "justify-center px-2" : "gap-3 px-6"
          }`}
        >
          <div className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)] bg-primary text-primary-foreground shadow-sm ring-1 ring-primary-foreground/10">
            <Database aria-hidden="true" className="size-5" />
          </div>
          {!isSidebarCollapsed ? (
            <div>
              <p className="technical-label text-[10px] tracking-[0.2em] text-sidebar-foreground/70 uppercase">
                SIAC / DB
              </p>
              <p className="mt-0.5 text-sm font-semibold tracking-[0.04em]">
                MANAGER
              </p>
            </div>
          ) : null}
        </div>

        <div className={`relative ${isSidebarCollapsed ? "px-2" : "px-4"}`}>
          <Separator className="bg-sidebar-border" />
          {!isSidebarCollapsed ? (
            <p className="technical-label px-2 pt-6 pb-3 text-[9px] tracking-[0.2em] text-sidebar-foreground/50 uppercase">
              Área de trabalho
            </p>
          ) : (
            <div className="pt-4" />
          )}
          <nav aria-label="Principal" className="space-y-1">
            {topLevelRoutes.map((route) => {
              const Icon = route.icon;
              const children = childRoutes(route.id);
              const selected = route.id === activeView;
              const childActive = children.some((child) => child.id === activeView);
              const hasChildren = children.length > 0;
              const isGroupExpanded = expandedGroupIds.has(route.id);

              return (
                <div className="space-y-1" key={route.id}>
                  <div className="flex items-center gap-1">
                    <Button
                    aria-current={selected ? "page" : undefined}
                    aria-label={isSidebarCollapsed ? route.label : undefined}
                    className={`sidebar-nav-item h-10 rounded-[var(--radius-control)] text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${
                      isSidebarCollapsed
                        ? "w-full justify-center px-0"
                        : "flex-1 justify-start gap-3 px-3"
                    } ${
                      selected || childActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-sidebar-foreground/75"
                    } ${
                      route.id === "oracle" && isOracleConnectionHighlighted
                        ? "oracle-connection-pulse-glow"
                        : ""
                    }`}
                    onClick={() => {
                      if (isSidebarCollapsed && hasChildren) {
                        expandSidebarWithGroup(route.id);
                        return;
                      }
                      handleNavigate(route.id);
                    }}
                    title={isSidebarCollapsed ? route.label : undefined}
                    variant="ghost"
                  >
                    <Icon aria-hidden="true" className="shrink-0 size-4" />
                    {!isSidebarCollapsed ? (
                      <span className="flex-1 text-left">{route.label}</span>
                    ) : null}
                    {route.id === "agenda" && agendaPasswordDefined ? (
                      <span
                        aria-label="Agenda protegida por senha"
                        className="text-sidebar-foreground/70"
                        role="img"
                        title="Agenda protegida por senha"
                      >
                        <Lock aria-hidden="true" className="size-3.5" />
                      </span>
                    ) : null}
                    {selected && !hasChildren && !isSidebarCollapsed ? (
                      <ChevronRight
                        aria-hidden="true"
                        className="size-3.5 opacity-65"
                      />
                    ) : null}
                    </Button>
                    {hasChildren && !isSidebarCollapsed ? (
                      <Button
                        aria-controls={`sidebar-group-${route.id}`}
                        aria-expanded={isGroupExpanded}
                        aria-label={`${isGroupExpanded ? "Recolher" : "Expandir"} ${route.label}`}
                        className="sidebar-nav-item size-10 shrink-0 rounded-[var(--radius-control)] px-0 text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                        onClick={() => toggleGroup(route.id)}
                        title={`${isGroupExpanded ? "Recolher" : "Expandir"} ${route.label}`}
                        variant="ghost"
                      >
                        {isGroupExpanded ? (
                          <ChevronDown aria-hidden="true" className="size-4" />
                        ) : (
                          <ChevronRight aria-hidden="true" className="size-4" />
                        )}
                      </Button>
                    ) : null}
                  </div>
                  {!isSidebarCollapsed && isGroupExpanded ? (
                    <div className="space-y-1" id={`sidebar-group-${route.id}`}>
                      {children.map((child) => {
                        const ChildIcon = child.icon;
                        const childSelected = child.id === activeView;

                        return (
                          <Button
                            aria-current={childSelected ? "page" : undefined}
                            className={`sidebar-nav-item h-9 w-full justify-start gap-3 rounded-[var(--radius-control)] pr-3 pl-9 text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${
                              childSelected
                                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                                : "text-sidebar-foreground/65"
                            }`}
                            key={child.id}
                            onClick={() => handleNavigate(child.id)}
                            variant="ghost"
                          >
                            <ChildIcon aria-hidden="true" className="size-3.5" />
                            <span className="flex-1 text-left">{child.label}</span>
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </nav>
        </div>

        <div
          className={`relative mt-auto border-t border-sidebar-border pt-2 pb-2 ${
            isSidebarCollapsed ? "px-2" : "px-4"
          }`}
        >
          <Button
            aria-controls="app-sidebar"
            aria-expanded={!isSidebarCollapsed}
            aria-label={
              isSidebarCollapsed ? "Expandir sidebar" : "Retrair sidebar"
            }
            className={`sidebar-nav-item h-9 rounded-[var(--radius-control)] text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${
              isSidebarCollapsed
                ? "w-full justify-center px-0"
                : "w-full justify-start gap-3 px-3"
            }`}
            onClick={() => setIsSidebarCollapsed((collapsed) => !collapsed)}
            title={isSidebarCollapsed ? "Expandir sidebar" : "Retrair sidebar"}
            variant="ghost"
          >
            {isSidebarCollapsed ? (
              <PanelLeftOpen aria-hidden="true" className="shrink-0 size-4" />
            ) : (
              <PanelLeftClose aria-hidden="true" className="shrink-0 size-4" />
            )}
            {!isSidebarCollapsed ? (
              <span className="flex-1 text-left">Retrair sidebar</span>
            ) : null}
          </Button>
        </div>

        {!isSidebarCollapsed ? (
        <div className="relative flex min-h-[52px] shrink-0 items-center justify-between gap-2 border-t border-sidebar-border px-6 py-2">
          <div className="min-w-0">
            <span className="technical-label block text-[9px] tracking-[0.16em] text-sidebar-foreground/50 uppercase">
              Sessão local
            </span>
            <p className="mt-0.5 truncate text-[10px] text-sidebar-foreground/55">
              NewSiacDbManager
            </p>
          </div>
          <Badge
            className="border-sidebar-border bg-sidebar-accent text-[9px] tracking-[0.12em] text-sidebar-accent-foreground uppercase"
            variant="outline"
          >
            Desktop
          </Badge>
        </div>
        ) : null}
      </aside>

      <div className="app-backdrop flex min-h-screen min-w-0 flex-1 flex-col md:h-dvh md:min-h-0 md:overflow-hidden">
        <header className="flex min-h-[76px] shrink-0 items-center justify-between gap-4 border-b border-border/80 bg-background/80 px-5 backdrop-blur-md sm:px-8 md:h-[76px]">
          <div>
            <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
              {activeRoute.eyebrow} / NewSiacDbManager
            </p>
            <p className="mt-1 text-sm font-medium">{activeRoute.label}</p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Badge
              className="gap-2 border-border bg-card/80 px-3 py-1.5 text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
              variant="outline"
            >
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-primary shadow-[0_0_0_3px_color-mix(in_oklch,var(--primary),transparent_75%)]"
              />
              Ambiente local
            </Badge>
          </div>
        </header>

        <main
          className="scrollbar-hidden w-full min-w-0 flex-1 px-5 py-8 sm:px-8 sm:py-10 md:min-h-0 md:overflow-y-auto"
          id="main-content"
          tabIndex={0}
        >
          {children}
        </main>

        <footer className="flex min-h-[52px] shrink-0 items-center justify-between border-t border-border/70 px-5 py-3.5 text-xs text-muted-foreground sm:px-8">
          <span>SIAC Sistemas</span>
          <nav
            aria-label="Site e redes sociais da SIAC Sistemas"
            className="flex items-center gap-1"
          >
            {footerLinks.map((link) => (
              <a
                aria-label={link.label}
                className="footer-social-link inline-flex size-8 items-center justify-center rounded-full text-muted-foreground"
                data-platform={link.platform}
                href={link.href}
                key={link.platform}
                onClick={(event) => handleFooterLinkClick(event, link.href)}
                rel="noopener noreferrer"
                target="_blank"
                title={link.label}
              >
                {link.icon}
              </a>
            ))}
          </nav>
        </footer>
      </div>
      <ExitConfirmationDialog
        confirmLabel={
          forceCloseAllowed
            ? "Fechar mesmo assim"
            : exitWarning
              ? "Sim, cancelar e fechar"
              : undefined
        }
        errorMessage={exitError ?? exitWarning}
        isExiting={isExiting}
        onConfirm={() => void handleConfirmExit()}
        onOpenChange={handleExitDialogOpenChange}
        open={isExitDialogOpen}
      />
    </div>
  );
}
