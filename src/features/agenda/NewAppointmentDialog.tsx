import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createAgendaAppointment,
  listAgendaAppointments,
  updateAgendaAppointment,
} from "@/infrastructure/tauri/commands";
import type {
  AgendaAppointment,
  AgendaAppointmentKind,
  AgendaClient,
  AgendaProfessional,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useToastStore } from "@/stores/toast-store";
import {
  findOverlapping,
  formatDateTime,
  intersectionInterval,
} from "./form-models";

function shockText(
  candidate: { startsAt: string; endsAt: string },
  appointment: AgendaAppointment,
): string {
  const shock = intersectionInterval(candidate, appointment);
  if (!shock) {
    return "";
  }
  const start = formatDateTime(shock.startsAt);
  const end = formatDateTime(shock.endsAt);
  const [startDate, startTime] = start.split(" ");
  const [endDate, endTime] = end.split(" ");
  return startDate === endDate
    ? `${startTime}–${endTime}`
    : `${start} até ${end}`;
}

function describeAppointment(appointment: AgendaAppointment): string {
  const who =
    appointment.kind === "personal"
      ? (appointment.title ?? "Compromisso pessoal")
      : (appointment.clientName ??
        appointment.title ??
        "Compromisso profissional");
  const professional = appointment.professionalName
    ? ` · ${appointment.professionalName}`
    : "";
  return `${who}${professional} (${formatDateTime(appointment.startsAt)} até ${formatDateTime(appointment.endsAt)})`;
}

interface NewAppointmentDialogProps {
  professionals: AgendaProfessional[];
  clients: AgendaClient[];
  onClose: () => void;
  onCreated: () => void;
  /** Quando presente, o diálogo edita este compromisso (D5). */
  appointment?: AgendaAppointment | null;
}

function defaultDateTime(offsetMinutes: number): string {
  const date = new Date(Date.now() + offsetMinutes * 60_000);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Criar/editar compromisso livre (D4; edição D5): profissional (com cliente
 * opcional) ou pessoal (com título). Na edição, o próprio registro é
 * excluído da checagem de sobreposição no frontend e no backend.
 */
export function NewAppointmentDialog({
  professionals,
  clients,
  onClose,
  onCreated,
  appointment = null,
}: NewAppointmentDialogProps) {
  const isEditing = appointment !== null;
  const showToast = useToastStore((state) => state.showToast);
  const titleId = useId();
  const [kind, setKind] = useState<AgendaAppointmentKind>(
    appointment?.kind ?? "professional",
  );
  const [startsAt, setStartsAt] = useState(
    () => appointment?.startsAt ?? defaultDateTime(60),
  );
  const [endsAt, setEndsAt] = useState(
    () => appointment?.endsAt ?? defaultDateTime(120),
  );
  const [professionalId, setProfessionalId] = useState(
    appointment?.professionalId ? String(appointment.professionalId) : "",
  );
  const [clientId, setClientId] = useState(
    appointment?.clientId ? String(appointment.clientId) : "",
  );
  const [title, setTitle] = useState(appointment?.title ?? "");
  const [note, setNote] = useState(appointment?.note ?? "");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [existingAppointments, setExistingAppointments] = useState<
    AgendaAppointment[]
  >([]);

  useEffect(() => {
    let disposed = false;
    void listAgendaAppointments({})
      .then((appointments) => {
        if (!disposed) {
          setExistingAppointments(appointments);
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
    };
  }, []);

  const overlapping = findOverlapping(
    { startsAt, endsAt },
    existingAppointments.filter(
      (existing) => !isEditing || existing.id !== appointment.id,
    ),
  );
  const hardConflict =
    kind === "professional" &&
    professionalId.length > 0 &&
    overlapping.some(
      (appointment) =>
        appointment.professionalId === Number(professionalId),
    );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const selectedClient = clients.find(
    (client) => String(client.id) === clientId,
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (hardConflict) {
      setErrorMessage(
        "Este profissional já tem um compromisso nesse horário. Escolha outro horário.",
      );
      return;
    }
    if (endsAt < startsAt) {
      setErrorMessage("O fim deve ser igual ou posterior ao início.");
      return;
    }
    if (kind === "professional" && professionalId.length === 0) {
      setErrorMessage("Selecione o profissional.");
      return;
    }
    if (kind === "personal" && title.trim().length === 0) {
      setErrorMessage("Informe o título do compromisso pessoal.");
      return;
    }
    setIsSaving(true);
    try {
      const input = {
        kind,
        title: kind === "personal" ? title.trim() : null,
        clientId:
          kind === "professional" && clientId.length > 0 ? Number(clientId) : null,
        professionalId:
          kind === "professional" ? Number(professionalId) : null,
        startsAt,
        endsAt,
        note: note.trim().length > 0 ? note.trim() : null,
      };
      if (isEditing) {
        await updateAgendaAppointment(appointment.id, input);
        showToast({ title: "Compromisso atualizado" });
      } else {
        await createAgendaAppointment(input);
        showToast({ title: "Compromisso criado" });
      }
      onCreated();
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-foreground/40 p-4">
      <div
        aria-labelledby={titleId}
        aria-modal="true"
        className="w-full max-w-lg rounded-[var(--radius-surface)] border bg-card p-6 text-card-foreground shadow-xl"
        role="dialog"
      >
        <h2 className="text-lg font-semibold tracking-[-0.02em]" id={titleId}>
          {isEditing ? "Editar compromisso" : "Novo compromisso"}
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Horário livre: compromissos profissionais e pessoais ficam juntos na
          mesma agenda.
        </p>

        <form className="mt-4 space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label htmlFor="agenda-appointment-kind">Tipo</Label>
            <Select
              id="agenda-appointment-kind"
              onChange={(event) =>
                setKind(event.target.value as AgendaAppointmentKind)
              }
              value={kind}
            >
              <option value="professional">Profissional</option>
              <option value="personal">Pessoal</option>
            </Select>
          </div>

          {kind === "personal" ? (
            <div className="space-y-2">
              <Label htmlFor="agenda-appointment-title">Título *</Label>
              <Input
                id="agenda-appointment-title"
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex.: Dentista, reunião de família…"
                value={title}
              />
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="agenda-appointment-professional">Profissional *</Label>
                <Select
                  id="agenda-appointment-professional"
                  onChange={(event) => setProfessionalId(event.target.value)}
                  value={professionalId}
                >
                  <option value="">Selecione o profissional</option>
                  {professionals.map((professional) => (
                    <option key={professional.id} value={professional.id}>
                      {professional.name}
                      {professional.specialty ? ` - ${professional.specialty}` : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="agenda-appointment-client">Cliente (opcional)</Label>
                <Select
                  id="agenda-appointment-client"
                  onChange={(event) => setClientId(event.target.value)}
                  value={clientId}
                >
                  <option value="">Sem cliente</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </Select>
                {selectedClient ? (
                  <p className="text-xs text-muted-foreground" role="status">
                    Telefone: {selectedClient.phone ?? "—"}
                    {selectedClient.phone2 ? ` · Fixo: ${selectedClient.phone2}` : ""}
                  </p>
                ) : null}
              </div>
            </>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="agenda-appointment-starts">Início *</Label>
              <Input
                id="agenda-appointment-starts"
                onChange={(event) => setStartsAt(event.target.value)}
                type="datetime-local"
                value={startsAt}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-appointment-ends">Fim *</Label>
              <Input
                id="agenda-appointment-ends"
                onChange={(event) => setEndsAt(event.target.value)}
                type="datetime-local"
                value={endsAt}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="agenda-appointment-note">Observações</Label>
            <Textarea
              id="agenda-appointment-note"
              onChange={(event) => setNote(event.target.value)}
              value={note}
            />
          </div>

          {overlapping.length > 0 ? (
            <div
              aria-live="assertive"
              className="space-y-1 text-sm text-warning"
              role="alert"
            >
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                {hardConflict
                  ? "Este profissional já tem um compromisso nesse horário."
                  : "Atenção: este horário concorre com outro compromisso."}
              </p>
              <ul className="list-inside list-disc">
                {overlapping.map((appointment) => (
                  <li key={appointment.id}>
                    {describeAppointment(appointment)} — choque{" "}
                    <strong>
                      {shockText({ startsAt, endsAt }, appointment)}
                    </strong>
                  </li>
                ))}
              </ul>
              {!hardConflict ? (
                <p>
                  Se confirmar, os dois compromissos ficam sobrepostos na agenda.
                </p>
              ) : (
                <p>Escolha outro horário ou outro profissional.</p>
              )}
            </div>
          ) : null}

          {errorMessage ? (
            <p aria-live="assertive" className="text-sm text-destructive" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button onClick={onClose} type="button" variant="outline">
              Cancelar
            </Button>
            <Button disabled={isSaving || hardConflict} type="submit">
              {isSaving
                ? isEditing
                  ? "Gravando…"
                  : "Criando…"
                : hardConflict
                  ? "Horário do profissional ocupado"
                  : overlapping.length > 0
                    ? isEditing
                      ? "Gravar mesmo assim"
                      : "Criar mesmo assim"
                    : isEditing
                      ? "Gravar alterações"
                      : "Criar compromisso"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
