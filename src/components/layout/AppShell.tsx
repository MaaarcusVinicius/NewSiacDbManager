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
import { ChevronRight, Database, Globe2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExitConfirmationDialog } from "@/components/layout/ExitConfirmationDialog";
import { Separator } from "@/components/ui/separator";
import { ThemeToggle } from "@/features/appearance/ThemeToggle";
import { appRoutes, type AppView } from "@/app/routes";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { useToastStore } from "@/stores/toast-store";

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
  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);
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

    try {
      const { getCurrentWindow } = await windowApiPromise;
      await getCurrentWindow().destroy();
    } catch {
      exitInProgress.current = false;
      setIsExiting(false);
      setExitError("Não foi possível fechar o sistema. Tente novamente.");
    }
  }, []);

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
        className="relative flex w-full flex-col overflow-hidden bg-sidebar text-sidebar-foreground md:h-dvh md:w-[252px] md:shrink-0"
      >
        <div aria-hidden="true" className="sidebar-grid pointer-events-none" />

        <div className="relative flex h-[76px] shrink-0 items-center gap-3 px-6">
          <div className="grid size-10 place-items-center rounded-[var(--radius-control)] bg-primary text-primary-foreground shadow-sm ring-1 ring-white/10">
            <Database aria-hidden="true" className="size-5" />
          </div>
          <div>
            <p className="technical-label text-[10px] tracking-[0.2em] text-sidebar-foreground/70 uppercase">
              SIAC / DB
            </p>
            <p className="mt-0.5 text-sm font-semibold tracking-[0.04em]">
              MANAGER
            </p>
          </div>
        </div>

        <div className="relative px-4">
          <Separator className="bg-sidebar-border" />
          <p className="technical-label px-2 pt-6 pb-3 text-[9px] tracking-[0.2em] text-sidebar-foreground/50 uppercase">
            Área de trabalho
          </p>
          <nav aria-label="Principal" className="space-y-1">
            {topLevelRoutes.map((route) => {
              const Icon = route.icon;
              const children = childRoutes(route.id);
              const selected = route.id === activeView;
              const childActive = children.some((child) => child.id === activeView);

              return (
                <div className="space-y-1" key={route.id}>
                  <Button
                    aria-current={selected ? "page" : undefined}
                    className={`h-10 w-full justify-start gap-3 rounded-[var(--radius-control)] px-3 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${
                      selected || childActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-sidebar-foreground/75"
                    } ${
                      route.id === "oracle" && isOracleConnectionHighlighted
                        ? "oracle-connection-pulse-glow"
                        : ""
                    }`}
                    onClick={() => handleNavigate(route.id)}
                    variant="ghost"
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    <span className="flex-1 text-left">{route.label}</span>
                    {selected || childActive ? (
                      <ChevronRight
                        aria-hidden="true"
                        className="size-3.5 opacity-65"
                      />
                    ) : null}
                  </Button>
                  {children.map((child) => {
                    const ChildIcon = child.icon;
                    const childSelected = child.id === activeView;

                    return (
                      <Button
                        aria-current={childSelected ? "page" : undefined}
                        className={`h-9 w-full justify-start gap-3 rounded-[var(--radius-control)] pr-3 pl-9 text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${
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
              );
            })}
          </nav>
        </div>

        <div className="relative mt-auto flex min-h-[52px] shrink-0 items-center justify-between gap-2 border-t border-sidebar-border px-6 py-2">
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
        errorMessage={exitError}
        isExiting={isExiting}
        onConfirm={() => void handleConfirmExit()}
        onOpenChange={handleExitDialogOpenChange}
        open={isExitDialogOpen}
      />
    </div>
  );
}
