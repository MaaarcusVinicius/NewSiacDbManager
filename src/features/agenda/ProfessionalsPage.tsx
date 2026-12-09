import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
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
import { ConfirmDialog } from "@/features/dba/components/ConfirmDialog";
import {
  deleteAgendaProfessional,
  listAgendaProfessionals,
  saveAgendaProfessional,
} from "@/infrastructure/tauri/commands";
import type { AgendaProfessional } from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useToastStore } from "@/stores/toast-store";
import { maskPhone } from "./form-models";

export function ProfessionalsPage() {
  const showToast = useToastStore((state) => state.showToast);
  const [professionals, setProfessionals] = useState<AgendaProfessional[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [contact, setContact] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgendaProfessional | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      setProfessionals(await listAgendaProfessionals());
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setSpecialty("");
    setContact("");
    setNameError(null);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length === 0) {
      setNameError("Informe o nome do profissional.");
      return;
    }
    setNameError(null);
    setIsSaving(true);
    try {
      await saveAgendaProfessional({
        id: editingId,
        name: name.trim(),
        specialty: specialty.trim().length > 0 ? specialty.trim() : null,
        contact: contact.trim().length > 0 ? contact : null,
      });
      showToast({ title: editingId ? "Profissional atualizado" : "Profissional cadastrado" });
      resetForm();
      await load();
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleEdit = (professional: AgendaProfessional) => {
    setEditingId(professional.id);
    setName(professional.name);
    setSpecialty(professional.specialty ?? "");
    setContact(professional.contact ?? "");
    setNameError(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    const deletedId = deleteTarget.id;
    try {
      await deleteAgendaProfessional(deletedId);
      showToast({ title: "Profissional excluído" });
      if (editingId === deletedId) {
        resetForm();
      }
      setDeleteTarget(null);
      await load();
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
      setDeleteTarget(null);
    }
  };

  return (
    <section aria-labelledby="agenda-professionals-title" className="space-y-7">
      <header className="max-w-2xl space-y-3">
        <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
          Agenda / Cadastros
        </p>
        <h1
          className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
          id="agenda-professionals-title"
        >
          Profissionais
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Profissionais dos compromissos. Nome e especialidade são gravados em
          maiúsculas e o contato somente com dígitos, como na origem.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>{editingId ? "Editar profissional" : "Novo profissional"}</CardTitle>
          <CardDescription>Preencha e grave; a lista atualiza em seguida.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="grid gap-4 sm:grid-cols-3" onSubmit={handleSave}>
            <div className="space-y-2">
              <Label htmlFor="agenda-professional-name">Nome Profissional *</Label>
              <Input
                aria-invalid={nameError ? true : undefined}
                id="agenda-professional-name"
                onChange={(event) => setName(event.target.value)}
                value={name}
              />
              {nameError ? (
                <p className="text-sm text-destructive" role="alert">
                  {nameError}
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-professional-specialty">Especialidade *</Label>
              <Input
                id="agenda-professional-specialty"
                onChange={(event) => setSpecialty(event.target.value)}
                value={specialty}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agenda-professional-contact">Celular</Label>
              <Input
                id="agenda-professional-contact"
                onChange={(event) => setContact(maskPhone(event.target.value))}
                value={contact}
              />
            </div>
            <div className="flex gap-2 sm:col-span-3">
              <Button disabled={isSaving} type="submit">
                {isSaving ? "Gravando…" : "Gravar"}
              </Button>
              {editingId ? (
                <Button onClick={resetForm} type="button" variant="outline">
                  Cancelar edição
                </Button>
              ) : null}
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
              Carregando profissionais…
            </p>
          ) : professionals.length === 0 ? (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
              role="status"
            >
              Nenhum profissional cadastrado. Use o formulário acima.
            </p>
          ) : (
            <DataGrid aria-label="Profissionais cadastrados" className="min-w-[560px]">
              <thead>
                <tr>
                  <th scope="col">Cód.</th>
                  <th scope="col">Nome</th>
                  <th scope="col">Especialidade</th>
                  <th scope="col">Contato</th>
                  <th className="text-right" scope="col">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody>
                {professionals.map((professional) => (
                  <tr key={professional.id}>
                    <td>{professional.id}</td>
                    <td className="font-medium">{professional.name}</td>
                    <td>{professional.specialty ?? "—"}</td>
                    <td>{professional.contact ?? "—"}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button
                          aria-label={`Editar ${professional.name}`}
                          onClick={() => handleEdit(professional)}
                          size="icon-sm"
                          type="button"
                          variant="ghost"
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          aria-label={`Excluir ${professional.name}`}
                          onClick={() => setDeleteTarget(professional)}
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

      {deleteTarget ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Excluir"
          description={`Excluir o profissional "${deleteTarget.name}"? Profissionais com compromissos não podem ser excluídos.`}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void handleDelete()}
          title="Excluir profissional"
        />
      ) : null}
    </section>
  );
}
