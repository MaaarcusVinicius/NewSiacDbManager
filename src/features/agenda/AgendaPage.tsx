import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function AgendaPage() {
  return (
    <section aria-labelledby="agenda-title" className="space-y-7">
      <header className="max-w-2xl space-y-3">
        <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
          Workspace / Planejamento
        </p>
        <h1
          id="agenda-title"
          className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
        >
          Agenda
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Espaço reservado para compromissos e rotinas do operador no ambiente
          local.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Compromissos</CardTitle>
          <CardDescription>
            Itens agendados e lembretes cadastrados pelo operador.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p
            aria-live="polite"
            className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
            role="status"
          >
            Nenhum compromisso agendado. Compromissos e lembretes cadastrados
            aparecerão aqui.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
