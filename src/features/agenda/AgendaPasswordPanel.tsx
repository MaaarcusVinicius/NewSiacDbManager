import { useState } from "react";
import type { FormEvent } from "react";
import { KeyRound } from "lucide-react";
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
  setAgendaPassword,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";
import { useToastStore } from "@/stores/toast-store";

/**
 * Definir/alterar/remover a senha única do módulo Agenda (D2.1).
 * A senha nunca é exibida de volta; o backend guarda apenas o hash.
 */
export function AgendaPasswordPanel() {
  const defined = useAgendaAccessStore((state) => state.defined);
  const markDefined = useAgendaAccessStore((state) => state.markDefined);
  const showToast = useToastStore((state) => state.showToast);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const clearFields = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (newPassword !== confirmPassword) {
      setErrorMessage("A nova senha e a confirmação não conferem.");
      return;
    }
    setIsSubmitting(true);
    try {
      const status = defined
        ? await changeAgendaPassword(currentPassword, newPassword)
        : await setAgendaPassword(newPassword);
      markDefined(status.defined, status.unlocked);
      clearFields();
      showToast({ title: "Senha da Agenda atualizada" });
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemove = async () => {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const status = await removeAgendaPassword(currentPassword);
      markDefined(status.defined, status.unlocked);
      clearFields();
      showToast({ title: "Senha da Agenda removida" });
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound aria-hidden="true" className="size-4" />
          Senha da Agenda
        </CardTitle>
        <CardDescription>
          {defined
            ? "A Agenda está protegida por senha. Para trocar ou remover, informe a senha atual."
            : "Nenhuma senha definida: a Agenda abre direto. Defina uma senha para proteger o menu."}{" "}
          Não há recuperação de senha pelo aplicativo — guarde-a em local seguro.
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
          {errorMessage ? (
            <p aria-live="assertive" className="text-sm font-medium text-destructive sm:col-span-2" role="alert">
              {errorMessage}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button disabled={isSubmitting || newPassword.length < 4} type="submit">
              {defined ? "Alterar senha" : "Definir senha"}
            </Button>
            {defined ? (
              <Button
                disabled={isSubmitting || currentPassword.length === 0}
                onClick={handleRemove}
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
  );
}
