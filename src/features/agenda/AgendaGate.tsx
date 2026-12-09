import { useEffect, useState } from "react";
import type { FormEvent, PropsWithChildren } from "react";
import { Lock } from "lucide-react";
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
import { sendAgendaPasswordRecovery } from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";

/**
 * Gate do módulo Agenda (decisão D2.1): sem senha definida, libera direto;
 * com senha, pede o desbloqueio antes de mostrar qualquer tela do módulo.
 * A autoridade é o backend — os commands de dados falham enquanto bloqueado
 * (`AGENDA_LOCKED`), mesmo que esta tela seja contornada.
 */
export function AgendaGate({ children }: PropsWithChildren) {
  const defined = useAgendaAccessStore((state) => state.defined);
  const unlocked = useAgendaAccessStore((state) => state.unlocked);
  const refresh = useAgendaAccessStore((state) => state.refresh);
  const unlock = useAgendaAccessStore((state) => state.unlock);
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRecovering, setIsRecovering] = useState(false);

  useEffect(() => {
    if (defined === null) {
      void refresh().catch(() => undefined);
    }
  }, [defined, refresh]);

  if (defined === null) {
    return (
      <p
        aria-live="polite"
        className="rounded-[var(--radius-surface)] border border-dashed bg-card/60 p-8 text-sm text-muted-foreground"
        role="status"
      >
        Verificando o acesso à Agenda…
      </p>
    );
  }

  if (!defined || unlocked) {
    return <>{children}</>;
  }

  const handleRecover = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    setIsRecovering(true);
    try {
      const destination = await sendAgendaPasswordRecovery();
      setInfoMessage(
        `Enviamos sua senha para "${destination}". Confira sua caixa de entrada.`,
      );
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsRecovering(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await unlock(password);
      setPassword("");
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
      setPassword("");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="agenda-lock-title" className="mx-auto max-w-md">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2" id="agenda-lock-title">
            <Lock aria-hidden="true" className="size-5" />
            Agenda protegida
          </CardTitle>
          <CardDescription>
            Informe a senha da Agenda para acessar compromissos, clientes e
            profissionais. Esqueceu? Use “Esqueci minha senha” para recebê-la
            no e-mail de recuperação.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="agenda-lock-password">Senha da Agenda</Label>
              <Input
                autoFocus
                id="agenda-lock-password"
                onChange={(event) => setPassword(event.target.value)}
                type="password"
                value={password}
              />
            </div>
            {errorMessage ? (
              <p aria-live="assertive" className="text-sm font-medium text-destructive" role="alert">
                {errorMessage}
              </p>
            ) : null}
            <Button className="w-full" disabled={isSubmitting || password.length === 0} type="submit">
              {isSubmitting ? "Verificando…" : "Desbloquear Agenda"}
            </Button>
            <Button
              className="w-full"
              disabled={isRecovering}
              onClick={handleRecover}
              type="button"
              variant="link"
            >
              {isRecovering ? "Enviando e-mail…" : "Esqueci minha senha"}
            </Button>
            {infoMessage ? (
              <p aria-live="polite" className="text-sm text-success" role="status">
                {infoMessage}
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
