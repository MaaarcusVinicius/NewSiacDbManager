import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  changeAgendaPassword,
  removeAgendaPassword,
  sendAgendaPasswordConfirmation,
  setAgendaPassword,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";
import { useToastStore } from "@/stores/toast-store";

/**
 * Definir/alterar/remover a senha única do módulo Agenda (D2.1 + recuperação):
 * exige o e-mail de recuperação, grava hash + cópia DPAPI no backend e envia
 * o e-mail de confirmação já com a senha. O envio usa o servidor SMTP fixo
 * da SIAC (KingHost), configurado no backend — o operador não o edita.
 */
export function AgendaPasswordPanel() {
  const defined = useAgendaAccessStore((state) => state.defined);
  const storedRecoveryEmail = useAgendaAccessStore(
    (state) => state.recoveryEmail,
  );
  const markDefined = useAgendaAccessStore((state) => state.markDefined);
  const refreshAccess = useAgendaAccessStore((state) => state.refresh);
  const showToast = useToastStore((state) => state.showToast);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRemoveDialogOpen, setIsRemoveDialogOpen] = useState(false);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);

  useEffect(() => {
    if (storedRecoveryEmail) {
      setRecoveryEmail(storedRecoveryEmail);
    }
  }, [storedRecoveryEmail]);

  const clearFields = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (recoveryEmail.trim().length === 0 || !recoveryEmail.includes("@")) {
      setErrorMessage("Informe o e-mail de recuperação da senha.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage("A nova senha e a confirmação não conferem.");
      return;
    }
    setIsSubmitting(true);
    try {
      const status = defined
        ? await changeAgendaPassword(
            currentPassword,
            newPassword,
            recoveryEmail.trim(),
          )
        : await setAgendaPassword(newPassword, recoveryEmail.trim());
      markDefined(status.defined, status.unlocked, status.recoveryEmail);
      clearFields();
      showToast({
        title: "Senha da Agenda atualizada",
        description:
          "E-mail de confirmação enviado para o e-mail de recuperação.",
      });
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code)
          : "";
      if (code === "AGENDA_EMAIL_FAILED" || code === "AGENDA_EMAIL_NOT_CONFIGURED") {
        // A senha foi gravada antes do envio: sincroniza o status (o painel
        // sai do modo "Definir" e o cadeado aparece) e oferece o reenvio.
        await refreshAccess().catch(() => undefined);
        clearFields();
        setEmailNotice(
          "A senha foi definida, mas o e-mail de confirmação não pôde ser enviado. Verifique sua conexão e tente reenviar.",
        );
      } else {
        setErrorMessage(normalizeIpcError(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendConfirmation = async () => {
    setErrorMessage(null);
    setIsResending(true);
    try {
      const destination = await sendAgendaPasswordConfirmation();
      setEmailNotice(null);
      showToast({
        title: "E-mail de confirmação enviado",
        description: `Enviado para "${destination}".`,
      });
    } catch (error) {
      setEmailNotice(
        "Ainda não foi possível enviar o e-mail. Verifique sua conexão e tente reenviar.",
      );
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsResending(false);
    }
  };

  const handleConfirmRemove = async (password: string) => {
    const status = await removeAgendaPassword(password);
    markDefined(status.defined, status.unlocked, status.recoveryEmail);
    clearFields();
    setIsRemoveDialogOpen(false);
    showToast({ title: "Senha da Agenda removida" });
  };

  return (
    <div className="space-y-4">
      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound aria-hidden="true" className="size-4" />
            Senha da Agenda
          </CardTitle>
          <CardDescription>
            {defined
              ? "A Agenda está protegida por senha. Ao alterar, um e-mail com a nova senha é enviado ao e-mail de recuperação."
              : "Defina uma senha para proteger o menu Agenda. Um e-mail com a senha é enviado ao e-mail de recuperação informado."}{" "}
            Se esquecer a senha, use “Esqueci minha senha” na tela de bloqueio.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSave}>
            {defined ? (
              <div className="space-y-2">
                <Label htmlFor="agenda-current-password">Senha atual</Label>
                <Input
                  id="agenda-current-password"
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  type="password"
                  value={currentPassword}
                />
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="agenda-new-password">Nova senha</Label>
              <Input
                id="agenda-new-password"
                minLength={4}
                onChange={(event) => setNewPassword(event.target.value)}
                type="password"
                value={newPassword}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-confirm-password">Confirmar nova senha</Label>
              <Input
                id="agenda-confirm-password"
                minLength={4}
                onChange={(event) => setConfirmPassword(event.target.value)}
                type="password"
                value={confirmPassword}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="agenda-recovery-email">E-mail de recuperação *</Label>
              <Input
                id="agenda-recovery-email"
                onChange={(event) => setRecoveryEmail(event.target.value)}
                placeholder="voce@empresa.com.br"
                type="email"
                value={recoveryEmail}
              />
              <p className="text-xs text-muted-foreground">
                Para ele serão enviados a confirmação da senha e, se esquecer,
                a recuperação.
              </p>
            </div>
            {emailNotice ? (
              <div
                aria-live="assertive"
                className="space-y-2 text-sm text-warning sm:col-span-2"
                role="alert"
              >
                <p className="flex items-start gap-2">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  {emailNotice}
                </p>
                <div className="flex flex-wrap gap-2 pl-6">
                  <Button
                    disabled={isResending}
                    onClick={handleResendConfirmation}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {isResending ? "Reenviando…" : "Reenviar e-mail de confirmação"}
                  </Button>
                </div>
              </div>
            ) : null}
            {errorMessage ? (
              <p
                aria-live="assertive"
                className="text-sm text-destructive sm:col-span-2"
                role="alert"
              >
                {errorMessage}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button
                disabled={
                  isSubmitting ||
                  newPassword.length < 4 ||
                  recoveryEmail.trim().length === 0
                }
                type="submit"
              >
                {defined ? "Alterar senha" : "Definir senha"}
              </Button>
              {defined ? (
                <Button
                  disabled={isSubmitting}
                  onClick={() => setIsRemoveDialogOpen(true)}
                  type="button"
                  variant="destructive"
                >
                  Remover senha
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>


      {isRemoveDialogOpen ? (
        <RemovePasswordDialog
          onCancel={() => setIsRemoveDialogOpen(false)}
          onConfirm={handleConfirmRemove}
        />
      ) : null}
    </div>
  );
}

/**
 * Diálogo de confirmação da remoção: a senha atual é digitada aqui
 * (separada do formulário) e só então o backend remove a proteção.
 */
function RemovePasswordDialog({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: (password: string) => Promise<void>;
}) {
  const titleId = useId();
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await onConfirm(password);
      // Sucesso: o pai fecha o diálogo.
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
      setPassword("");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4">
      <form
        aria-labelledby={titleId}
        aria-modal="true"
        className="w-full max-w-md rounded-[var(--radius-surface)] border bg-card p-6 text-card-foreground shadow-xl"
        onSubmit={handleSubmit}
        role="dialog"
      >
        <h2 className="text-lg font-semibold tracking-[-0.02em]" id={titleId}>
          Remover senha da Agenda
        </h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          A Agenda deixará de pedir senha para ser acessada. Confirme digitando
          a senha atual.
        </p>
        <div className="mt-4 space-y-2">
          <Label htmlFor="agenda-remove-password">Senha atual</Label>
          <Input
            autoFocus
            id="agenda-remove-password"
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            value={password}
          />
        </div>
        {errorMessage ? (
          <p aria-live="assertive" className="mt-3 text-sm text-destructive" role="alert">
            {errorMessage}
          </p>
        ) : null}
        <div className="mt-6 flex justify-end gap-2">
          <Button onClick={onCancel} type="button" variant="outline">
            Cancelar
          </Button>
          <Button
            disabled={isSubmitting || password.length === 0}
            type="submit"
            variant="destructive"
          >
            {isSubmitting ? "Removendo…" : "Remover senha"}
          </Button>
        </div>
      </form>
    </div>
  );
}

