import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/features/dba/components/ConfirmDialog";
import {
  deleteAgendaAppointment,
  listAgendaAppointments,
  listAgendaClients,
  listAgendaProfessionals,
} from "@/infrastructure/tauri/commands";
import type {
  AgendaAppointment,
  AgendaAppointmentKind,
  AgendaClient,
  AgendaProfessional,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useToastStore } from "@/stores/toast-store";
import { AgendaPasswordPanel } from "./AgendaPasswordPanel";
import {
  formatDateTime,
  intersectionInterval,
  overlappingMap,
} from "./form-models";

function appointmentLabel(appointment: AgendaAppointment): string {
  if (appointment.kind === "personal") {
    return appointment.title ?? "Pessoal";
  }
  const who =
    appointment.clientName ?? appointment.title ?? "Profissional";
  return appointment.professionalName
    ? `${who} (${appointment.professionalName})`
    : who;
}

/** Intervalo unificado de todos os choques de um compromisso, compacto. */
function mergedShockLabel(
  appointment: AgendaAppointment,
  others: readonly AgendaAppointment[],
): string {
  let start: string | null = null;
  let end: string | null = null;
  for (const other of others) {
    const shock = intersectionInterval(appointment, other);
    if (!shock) {
      continue;
    }
    if (start === null || shock.startsAt < start) {
      start = shock.startsAt;
    }
    if (end === null || shock.endsAt > end) {
      end = shock.endsAt;
    }
  }
  if (start === null || end === null) {
    return "";
  }
  const startText = formatDateTime(start);
  const endText = formatDateTime(end);
  const [startDate, startTime] = startText.split(" ");
  const [endDate, endTime] = endText.split(" ");
  return startDate === endDate
    ? `${startTime}–${endTime}`
    : `${startText} até ${endText}`;
}
import { NewAppointmentDialog } from "./NewAppointmentDialog";

function todayDate(): string {
  const date = new Date();
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function AgendaPage() {
  const showToast = useToastStore((state) => state.showToast);
  const [appointments, setAppointments] = useState<AgendaAppointment[]>([]);
  const [professionals, setProfessionals] = useState<AgendaProfessional[]>([]);
  const [clients, setClients] = useState<AgendaClient[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [fromDate, setFromDate] = useState(todayDate);
  const [toDate, setToDate] = useState(todayDate);
  const [kindFilter, setKindFilter] = useState<"" | AgendaAppointmentKind>("");
  const [professionalFilter, setProfessionalFilter] = useState("");
  const [clientFilter, setClientFilter] = useState("");

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] =
    useState<AgendaAppointment | null>(null);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AgendaAppointment | null>(null);

  const loadAppointments = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      setAppointments(
        await listAgendaAppointments({
          from: fromDate ? `${fromDate}T00:00` : null,
          to: toDate ? `${toDate}T23:59` : null,
          kind: kindFilter || null,
          professionalId:
            professionalFilter.length > 0 ? Number(professionalFilter) : null,
          clientId: clientFilter.length > 0 ? Number(clientFilter) : null,
        }),
      );
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsLoading(false);
    }
  }, [clientFilter, fromDate, kindFilter, professionalFilter, toDate]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  useEffect(() => {
    void Promise.all([listAgendaProfessionals(), listAgendaClients("")])
      .then(([loadedProfessionals, loadedClients]) => {
        setProfessionals(loadedProfessionals);
        setClients(loadedClients);
      })
      .catch(() => undefined);
  }, []);

  const overlapping = overlappingMap(appointments);

  const handleDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    try {
      await deleteAgendaAppointment(deleteTarget.id);
      showToast({ title: "Compromisso excluído" });
      setDeleteTarget(null);
      await loadAppointments();
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
      setDeleteTarget(null);
    }
  };

  return (
    <section aria-labelledby="agenda-title" className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl space-y-3">
          <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
            Workspace / Agenda
          </p>
          <h1
            className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
            id="agenda-title"
          >
            Agendamentos
          </h1>
          <p className="max-w-xl text-sm leading-6 text-muted-foreground">
            Compromissos profissionais e pessoais juntos, em horário livre.
            Filtre pelo período e pelo tipo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => setIsPasswordOpen((open) => !open)}
            type="button"
            variant="outline"
          >
            <KeyRound aria-hidden="true" />
            Senha da Agenda
          </Button>
          <Button
            onClick={() => {
              setEditingAppointment(null);
              setIsDialogOpen(true);
            }}
            type="button"
          >
            <Plus aria-hidden="true" />
            Novo compromisso
          </Button>
        </div>
      </header>

      {isPasswordOpen ? <AgendaPasswordPanel /> : null}

      <Card>
        <CardHeader>
          <CardTitle>Compromissos</CardTitle>
          <CardDescription>
            Excluir fica no botão de cada linha, com confirmação.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
            onSubmit={(event) => {
              event.preventDefault();
              void loadAppointments();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="agenda-filter-from">De</Label>
              <Input
                id="agenda-filter-from"
                onChange={(event) => setFromDate(event.target.value)}
                type="date"
                value={fromDate}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-filter-to">Até</Label>
              <Input
                id="agenda-filter-to"
                onChange={(event) => setToDate(event.target.value)}
                type="date"
                value={toDate}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-filter-kind">Tipo</Label>
              <Select
                id="agenda-filter-kind"
                onChange={(event) =>
                  setKindFilter(event.target.value as "" | AgendaAppointmentKind)
                }
                value={kindFilter}
              >
                <option value="">Todos</option>
                <option value="professional">Profissional</option>
                <option value="personal">Pessoal</option>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-filter-professional">Profissional</Label>
              <Select
                id="agenda-filter-professional"
                onChange={(event) => setProfessionalFilter(event.target.value)}
                value={professionalFilter}
              >
                <option value="">Todos</option>
                {professionals.map((professional) => (
                  <option key={professional.id} value={professional.id}>
                    {professional.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-filter-client">Cliente</Label>
              <Select
                id="agenda-filter-client"
                onChange={(event) => setClientFilter(event.target.value)}
                value={clientFilter}
              >
                <option value="">Todos</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </Select>
            </div>
          </form>

          {errorMessage ? (
            <p aria-live="assertive" className="text-sm text-destructive" role="alert">
              {errorMessage}
            </p>
          ) : null}

          {isLoading ? (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
              role="status"
            >
              Carregando compromissos…
            </p>
          ) : appointments.length === 0 ? (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
              role="status"
            >
              Nenhum compromisso no período. Use “Novo compromisso” para criar.
            </p>
          ) : (
            <DataGrid aria-label="Compromissos agendados" className="min-w-[760px]">
              <thead>
                <tr>
                  <th scope="col">Início</th>
                  <th scope="col">Fim</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Título / Cliente</th>
                  <th scope="col">Profissional</th>
                  <th className="text-right" scope="col">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody>
                {appointments.map((appointment) => (
                  <tr key={appointment.id}>
                    <td>{formatDateTime(appointment.startsAt)}</td>
                    <td>{formatDateTime(appointment.endsAt)}</td>
                    <td>
                      <Badge
                        variant={
                          appointment.kind === "professional" ? "default" : "secondary"
                        }
                      >
                        {appointment.kind === "professional" ? "Profissional" : "Pessoal"}
                      </Badge>
                    </td>
                    <td>
                      <span className="font-medium">
                        {appointment.kind === "personal"
                          ? (appointment.title ?? "—")
                          : (appointment.clientName ?? appointment.title ?? "—")}
                      </span>
                      {overlapping.has(appointment.id) ? (
                        <span
                          className="mt-0.5 flex items-center gap-1 text-xs text-warning"
                          title={`Concorre com: ${(overlapping.get(appointment.id) ?? [])
                            .map((other) => appointmentLabel(other))
                            .join(", ")}`}
                        >
                          <AlertTriangle aria-hidden="true" className="size-3 shrink-0" />
                          concorrente ·{" "}
                          {mergedShockLabel(
                            appointment,
                            overlapping.get(appointment.id) ?? [],
                          )}
                        </span>
                      ) : null}
                    </td>
                    <td>{appointment.professionalName ?? "—"}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button
                          aria-label="Editar compromisso"
                          onClick={() => {
                            setEditingAppointment(appointment);
                            setIsDialogOpen(true);
                          }}
                          size="icon-sm"
                          type="button"
                          variant="ghost"
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          aria-label="Excluir compromisso"
                          onClick={() => setDeleteTarget(appointment)}
                          size="icon-sm"
                          type="button"
                          variant="ghost"
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataGrid>
          )}
        </CardContent>
      </Card>

      {isDialogOpen ? (
        <NewAppointmentDialog
          appointment={editingAppointment}
          clients={clients}
          onClose={() => {
            setIsDialogOpen(false);
            setEditingAppointment(null);
          }}
          onCreated={() => {
            setIsDialogOpen(false);
            setEditingAppointment(null);
            void loadAppointments();
          }}
          professionals={professionals}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Excluir"
          description={`Excluir o compromisso de ${formatDateTime(deleteTarget.startsAt)}?`}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void handleDelete()}
          title="Excluir compromisso"
        />
      ) : null}
    </section>
  );
}
