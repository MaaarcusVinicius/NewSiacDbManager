import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getLocalLogs,
  type LocalLogsSnapshot,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";

interface LocalLogsDialogProps {
  onClose: () => void;
}

function formatLogFileSize(sizeBytes: number): string {
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }
  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toLocaleString("pt-BR", {
    maximumFractionDigits: 1,
  })} MB`;
}

function formatModifiedAt(modifiedAtUnixMs: number | null): string {
  if (modifiedAtUnixMs === null) {
    return "Data de modificação indisponível";
  }
  const date = new Date(modifiedAtUnixMs);
  if (Number.isNaN(date.getTime())) {
    return "Data de modificação indisponível";
  }
  return `Modificado em ${new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "medium",
  }).format(date)}`;
}

export function LocalLogsDialog({ onClose }: LocalLogsDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const requestRef = useRef(0);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [logs, setLogs] = useState<LocalLogsSnapshot | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedFileName, setCopiedFileName] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    const requestId = ++requestRef.current;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const snapshot = await getLocalLogs();
      if (requestRef.current !== requestId) {
        return;
      }
      setLogs(snapshot);
      setSelectedFileName((current) =>
        current && snapshot.files.some((file) => file.name === current)
          ? current
          : (snapshot.files[0]?.name ?? null),
      );
    } catch (error) {
      if (requestRef.current !== requestId) {
        return;
      }
      setErrorMessage(normalizeIpcError(error));
    } finally {
      if (requestRef.current === requestId) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadLogs();
    return () => {
      requestRef.current += 1;
    };
  }, [loadLogs]);

  useEffect(
    () => () => {
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (closeButtonRef.current ?? dialogRef.current)?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusableElements = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements.at(-1);

      if (!firstElement || !lastElement) {
        event.preventDefault();
        dialogRef.current?.focus();
      } else if (
        event.shiftKey &&
        document.activeElement === firstElement
      ) {
        event.preventDefault();
        lastElement.focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === lastElement
      ) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  const files = logs?.files ?? [];
  const selectedFile =
    files.find((file) => file.name === selectedFileName) ?? files[0] ?? null;

  const copySelectedLog = async () => {
    if (!selectedFile || selectedFile.content.length === 0) {
      return;
    }
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopiedFileName(selectedFile.name);
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = setTimeout(() => {
        setCopiedFileName(null);
      }, 2000);
    } catch {
      // Clipboard unavailable (permission/context): the log stays selectable.
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] grid place-items-center bg-foreground/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex items-start justify-between gap-4 border-b p-5 sm:p-6">
          <div className="space-y-1">
            <p className="technical-label text-[10px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
              Administração / Usuários Oracle
            </p>
            <h2
              className="text-lg font-semibold tracking-[-0.02em]"
              id={titleId}
            >
              Logs locais
            </h2>
            <p
              className="text-xs leading-5 text-muted-foreground"
              id={descriptionId}
            >
              Trechos recentes dos logs locais do aplicativo, somente leitura.
            </p>
          </div>
          <Button
            aria-label="Fechar logs locais"
            onClick={onClose}
            ref={closeButtonRef}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <X aria-hidden="true" />
          </Button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 sm:p-6">
          {isLoading && !logs ? (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed bg-muted/40 p-4 text-sm text-muted-foreground"
              role="status"
            >
              Carregando logs locais…
            </p>
          ) : null}

          {errorMessage ? (
            <div
              aria-live="assertive"
              className="rounded-[var(--radius-surface)] border border-destructive/30 bg-destructive/5 p-3"
              role="alert"
            >
              <p className="text-sm leading-5 text-destructive">
                {errorMessage}
              </p>
              <Button
                className="mt-2"
                onClick={() => void loadLogs()}
                size="xs"
                type="button"
                variant="outline"
              >
                Tentar novamente
              </Button>
            </div>
          ) : null}

          {logs && logs.files.length === 0 && !isLoading && !errorMessage ? (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
              role="status"
            >
              Nenhum log local encontrado.
            </p>
          ) : null}

          {selectedFile ? (
            <>
              <div
                aria-label="Arquivos de log"
                className="flex flex-wrap gap-2"
                role="group"
              >
                {files.map((file) => {
                  const selected = file.name === selectedFile.name;
                  return (
                    <Button
                      aria-pressed={selected}
                      className={
                        selected
                          ? "border-primary bg-primary/10 text-primary hover:bg-primary/15"
                          : undefined
                      }
                      key={file.name}
                      onClick={() => setSelectedFileName(file.name)}
                      size="xs"
                      title={file.name}
                      type="button"
                      variant="outline"
                    >
                      {file.name}
                    </Button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{formatLogFileSize(selectedFile.sizeBytes)}</span>
                <span>{formatModifiedAt(selectedFile.modifiedAtUnixMs)}</span>
                {selectedFile.truncated ? (
                  <span className="font-medium text-warning">
                    Trecho final do arquivo (limitado)
                  </span>
                ) : null}
              </div>

              <pre
                aria-label={`Conteúdo do log ${selectedFile.name}`}
                className="max-h-[48vh] min-h-48 overflow-auto rounded-[var(--radius-surface)] border border-border bg-muted p-4 font-mono text-xs leading-5 whitespace-pre-wrap break-words select-text"
                tabIndex={0}
              >
                {selectedFile.content || "Sem registros neste arquivo."}
              </pre>
            </>
          ) : null}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-4 sm:px-6">
          <p className="text-xs text-muted-foreground">
            Somente leitura · trechos recentes
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              disabled={isLoading}
              onClick={() => void loadLogs()}
              size="sm"
              type="button"
              variant="outline"
            >
              <RefreshCw
                aria-hidden="true"
                className={
                  isLoading ? "animate-spin motion-reduce:animate-none" : undefined
                }
              />
              Atualizar
            </Button>
            <Button
              disabled={
                !selectedFile ||
                selectedFile.content.length === 0 ||
                isLoading
              }
              onClick={() => void copySelectedLog()}
              size="sm"
              type="button"
              variant="outline"
            >
              <Copy aria-hidden="true" />
              {selectedFile && copiedFileName === selectedFile.name
                ? "Copiado"
                : "Copiar log"}
            </Button>
            <Button onClick={onClose} size="sm" type="button">
              Fechar
            </Button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
