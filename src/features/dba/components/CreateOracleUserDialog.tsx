import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  CreateOracleUserResponse,
  DbaUser,
} from "@/infrastructure/tauri/commands";
import {
  formatIpcErrorDetails,
  getOracleUserCreationProgress,
  normalizeIpcError,
} from "@/infrastructure/tauri/errors";

interface CreateOracleUserDialogProps {
  users: DbaUser[];
  onClose: () => void;
  onCreateUser: (username: string) => Promise<CreateOracleUserResponse>;
}

const ORACLE_USERNAME_PATTERN = /^[A-Z][A-Z0-9_$#]{0,127}$/;

export function CreateOracleUserDialog({
  users,
  onClose,
  onCreateUser,
}: CreateOracleUserDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);
  const [username, setUsername] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);

  const normalizedUsername = username.trim().toUpperCase();
  const usernameExists = users.some(
    (user) => user.username.toUpperCase() === normalizedUsername,
  );
  const usernameError =
    normalizedUsername.length === 0
      ? null
      : !ORACLE_USERNAME_PATTERN.test(normalizedUsername)
        ? "Use uma letra no início e somente letras, números, _, $ ou #."
        : usernameExists
          ? "Este usuário já consta na lista carregada."
          : null;
  const usernameIsValid =
    normalizedUsername.length > 0 &&
    ORACLE_USERNAME_PATTERN.test(normalizedUsername) &&
    !usernameExists;
  const operationProgress = getOracleUserCreationProgress(submitError);

  const handleClose = useCallback(() => {
    if (!isSubmittingRef.current) {
      onClose();
    }
  }, [onClose]);

  const handleSubmit = useCallback(async () => {
    if (!usernameIsValid || isSubmittingRef.current) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onCreateUser(normalizedUsername);
      onClose();
    } catch (error) {
      setSubmitError(error);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [
    normalizedUsername,
    onClose,
    onCreateUser,
    usernameIsValid,
  ]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    inputRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSubmittingRef.current) {
        event.preventDefault();
        handleClose();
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
  }, [handleClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-foreground/50 p-4"
      onMouseDown={(event) => {
        if (!isSubmittingRef.current && event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="w-full max-w-xl overflow-hidden rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
        role="dialog"
        aria-busy={isSubmitting}
      >
        <header className="flex items-start justify-between gap-4 border-b p-5 sm:p-6">
          <div className="space-y-1">
            <p className="technical-label text-[10px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
              Administração / Usuários Oracle
            </p>
            <h2 className="text-lg font-semibold tracking-[-0.02em]" id={titleId}>
              Criar usuário Oracle
            </h2>
          </div>
          <button
            aria-label="Fechar criação de usuário"
            className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            disabled={isSubmitting}
            onClick={handleClose}
            type="button"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>

        <div className="space-y-5 p-5 sm:p-6">
          <p
            className="text-sm leading-6 text-muted-foreground"
            id={descriptionId}
          >
            Informe o identificador do novo usuário. Ele será normalizado para
            caixa alta. Ao confirmar, o template fixo criará e desbloqueará a
            conta.
          </p>

          <div className="space-y-2">
            <label
              className="space-y-1.5 text-xs font-medium"
              htmlFor="create-oracle-username"
            >
              Nome do usuário Oracle
              <input
                autoCapitalize="characters"
                autoComplete="off"
                className="h-9 w-full rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive"
                id="create-oracle-username"
                maxLength={128}
                onChange={(event) =>
                  setUsername(event.currentTarget.value.toUpperCase())
                }
                placeholder="NOVO_USUARIO"
                ref={inputRef}
                spellCheck={false}
                value={username}
                aria-invalid={Boolean(usernameError)}
                aria-describedby={
                  usernameError ? "create-user-validation" : "create-user-hint"
                }
              />
            </label>
            {usernameError ? (
              <p
                className="text-xs leading-5 text-destructive"
                id="create-user-validation"
                role="alert"
              >
                {usernameError}
              </p>
            ) : usernameIsValid ? (
              <p
                className="text-xs leading-5 text-primary"
                id="create-user-validation"
                role="status"
              >
                Nome válido na lista carregada; o backend fará a validação final.
              </p>
            ) : (
              <p
                className="text-xs leading-5 text-muted-foreground"
                id="create-user-hint"
              >
                Comece com uma letra. São aceitos letras, números, _, $ e #.
              </p>
            )}
          </div>

          <section
            aria-label="Padrões do usuário Oracle"
            className="grid gap-3 rounded-[var(--radius-surface)] border border-border bg-muted/40 p-4 sm:grid-cols-3"
          >
            <div>
              <p className="text-xs text-muted-foreground">Tablespace padrão</p>
              <p className="technical-label mt-1 text-sm font-semibold">DADOS</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Tablespace temporária</p>
              <p className="technical-label mt-1 text-sm font-semibold">TEMPO</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Profile</p>
              <p className="technical-label mt-1 text-sm font-semibold">DEFAULT</p>
            </div>
            <div className="sm:col-span-3">
              <p className="text-xs text-muted-foreground">Privilégios iniciais</p>
              <p className="technical-label mt-1 text-sm font-semibold">
                CONNECT · CREATE SESSION
              </p>
            </div>
          </section>

          <div className="space-y-2 rounded-[var(--radius-control)] border border-border bg-background px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            <p>
              O template aplica uma senha inicial fixa, embutida no executável e
              extraível. O valor não é exibido nesta tela.
            </p>
            <p>
              O Oracle pode manter etapas concluídas se uma instrução posterior
              falhar. A execução para no primeiro erro; confira o estado no Oracle
              antes de tentar novamente.
            </p>
          </div>

          {isSubmitting ? (
            <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
              Criando usuário Oracle…
            </p>
          ) : null}

          {submitError ? (
            <div className="space-y-3 rounded-[var(--radius-control)] border border-destructive/50 bg-destructive/5 p-3">
              <p className="text-sm leading-5 text-destructive" role="alert">
                {normalizeIpcError(submitError)}
              </p>
              {operationProgress ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  Etapas concluídas: {operationProgress.completedSteps} de{" "}
                  {operationProgress.totalSteps}
                  {operationProgress.currentStep !== null
                    ? operationProgress.outcomeUnknown
                      ? `. Etapa ${operationProgress.currentStep}: resultado não confirmado.`
                      : `. Etapa ${operationProgress.currentStep} não iniciada.`
                    : "."}
                </p>
              ) : null}
              <details open className="text-xs">
                <summary className="cursor-pointer font-medium">
                  Detalhes da operação Oracle (copiáveis)
                </summary>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded border border-border bg-background p-2 text-[11px] leading-5 select-text">
                  {formatIpcErrorDetails("create_oracle_user", submitError)}
                </pre>
              </details>
            </div>
          ) : null}
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t p-4 sm:px-6">
          <Button
            disabled={isSubmitting}
            onClick={handleClose}
            type="button"
            variant="outline"
          >
            Fechar
          </Button>
          <Button
            disabled={!usernameIsValid || isSubmitting}
            onClick={() => void handleSubmit()}
            type="button"
          >
            {isSubmitting ? "Criando…" : "Criar usuário"}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
