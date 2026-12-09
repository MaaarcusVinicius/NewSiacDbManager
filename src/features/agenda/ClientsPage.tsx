import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/features/dba/components/ConfirmDialog";
import {
  deleteAgendaClient,
  listAgendaClients,
  saveAgendaClient,
} from "@/infrastructure/tauri/commands";
import type { AgendaClient } from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useToastStore } from "@/stores/toast-store";
import {
  isValidCnpj,
  isValidCpf,
  maskCep,
  maskDocument,
  maskPhone,
  onlyDigits,
} from "./form-models";

type PersonType = "juridica" | "fisica" | "outros";

interface ClientFormState {
  name: string;
  birthDate: string;
  document: string;
  rg: string;
  cep: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  uf: string;
  phone: string;
  phone2: string;
  note: string;
}

const EMPTY_FORM: ClientFormState = {
  name: "",
  birthDate: "",
  document: "",
  rg: "",
  cep: "",
  address: "",
  number: "",
  complement: "",
  district: "",
  city: "",
  uf: "",
  phone: "",
  phone2: "",
  note: "",
};

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function ClientsPage() {
  const showToast = useToastStore((state) => state.showToast);
  const [clients, setClients] = useState<AgendaClient[]>([]);
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AgendaClient | null>(null);
  const [form, setForm] = useState<ClientFormState>(EMPTY_FORM);
  const [personType, setPersonType] = useState<PersonType>("juridica");
  const [documentWarning, setDocumentWarning] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgendaClient | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async (term: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      setClients(await listAgendaClients(term));
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load("");
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setPersonType("juridica");
    setDocumentWarning(null);
    setNameError(null);
    setFormOpen(true);
  };

  const openEdit = (client: AgendaClient) => {
    setEditing(client);
    setForm({
      name: client.name,
      birthDate: client.birthDate ?? "",
      document: client.cpf ?? "",
      rg: client.rg ?? "",
      cep: client.cep ?? "",
      address: client.address ?? "",
      number: client.number ?? "",
      complement: client.complement ?? "",
      district: client.district ?? "",
      city: client.city ?? "",
      uf: client.uf ?? "",
      phone: client.phone ?? "",
      phone2: client.phone2 ?? "",
      note: client.note ?? "",
    });
    // Como na origem: tipo de pessoa inferido pelo tamanho do documento.
    setPersonType(onlyDigits(client.cpf ?? "").length > 11 ? "juridica" : "fisica");
    setDocumentWarning(null);
    setNameError(null);
    setFormOpen(true);
  };

  const handleDocumentBlur = () => {
    const digits = onlyDigits(form.document);
    if (digits.length === 0) {
      setDocumentWarning(null);
      return;
    }
    if (personType === "fisica" && !isValidCpf(form.document)) {
      setDocumentWarning("CPF inválido — confira os dígitos (é possível salvar mesmo assim).");
    } else if (personType === "juridica" && !isValidCnpj(form.document)) {
      setDocumentWarning("CNPJ inválido — confira os dígitos (é possível salvar mesmo assim).");
    } else {
      setDocumentWarning(null);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (form.name.trim().length === 0) {
      setNameError("Informe o nome do cliente.");
      return;
    }
    setNameError(null);
    setIsSaving(true);
    try {
      await saveAgendaClient({
        id: editing?.id ?? null,
        name: form.name.trim(),
        birthDate: nullable(form.birthDate),
        cpf: nullable(form.document),
        rg: nullable(form.rg),
        cep: nullable(form.cep),
        address: nullable(form.address),
        number: nullable(form.number),
        complement: nullable(form.complement),
        district: nullable(form.district),
        city: nullable(form.city),
        uf: nullable(form.uf),
        phone: nullable(form.phone),
        phone2: nullable(form.phone2),
        note: nullable(form.note),
      });
      showToast({ title: editing ? "Cliente atualizado" : "Cliente cadastrado" });
      setFormOpen(false);
      setEditing(null);
      await load(search);
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    try {
      await deleteAgendaClient(deleteTarget.id);
      showToast({ title: "Cliente excluído" });
      setDeleteTarget(null);
      await load(search);
    } catch (error) {
      setErrorMessage(normalizeIpcError(error));
      setDeleteTarget(null);
    }
  };

  const setField = (field: keyof ClientFormState, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  return (
    <section aria-labelledby="agenda-clients-title" className="space-y-7">
      <header className="max-w-2xl space-y-3">
        <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
          Agenda / Cadastros
        </p>
        <h1
          className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
          id="agenda-clients-title"
        >
          Clientes
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Cadastro de clientes para os compromissos profissionais. Pesquise por
          nome ou endereço.
        </p>
      </header>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle>Clientes cadastrados</CardTitle>
            <CardDescription>Editar e excluir usam os botões de cada linha.</CardDescription>
          </div>
          <Button onClick={openCreate} size="sm" type="button">
            <Plus aria-hidden="true" />
            Novo Cliente
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void load(search);
            }}
          >
            <div className="min-w-64 flex-1 space-y-2">
              <Label htmlFor="agenda-client-search">Nome ou endereço</Label>
              <Input
                id="agenda-client-search"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Digite para pesquisar"
                value={search}
              />
            </div>
            <Button type="submit" variant="outline">
              Pesquisar
            </Button>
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
              Carregando clientes…
            </p>
          ) : clients.length === 0 ? (
            <p
              aria-live="polite"
              className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
              role="status"
            >
              Nenhum cliente encontrado. Use “Novo Cliente” para cadastrar.
            </p>
          ) : (
            <DataGrid aria-label="Clientes cadastrados" className="min-w-[720px]">
              <thead>
                <tr>
                  <th scope="col">Cód.</th>
                  <th scope="col">Nome</th>
                  <th scope="col">Endereço</th>
                  <th scope="col">Cidade</th>
                  <th scope="col">Telefone</th>
                  <th className="text-right" scope="col">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody>
                {clients.map((client) => (
                  <tr key={client.id}>
                    <td>{client.id}</td>
                    <td className="font-medium">{client.name}</td>
                    <td>{client.address ?? "—"}</td>
                    <td>
                      {client.city ?? "—"}
                      {client.uf ? `/${client.uf}` : ""}
                    </td>
                    <td>{client.phone ?? "—"}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button
                          aria-label={`Editar ${client.name}`}
                          onClick={() => openEdit(client)}
                          size="icon-sm"
                          type="button"
                          variant="ghost"
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          aria-label={`Excluir ${client.name}`}
                          onClick={() => setDeleteTarget(client)}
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

      {formOpen ? (
        <Card>
          <CardHeader>
            <CardTitle>{editing ? "Editar cliente" : "Novo cliente"}</CardTitle>
            <CardDescription>
              Campos com * são obrigatórios. CPF/CNPJ inválido apenas avisa — é
              possível salvar mesmo assim.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSave}>
              <fieldset className="space-y-2 sm:col-span-2">
                <legend className="text-sm font-medium">Tipo de pessoa</legend>
                <div className="flex flex-wrap gap-4">
                  {(
                    [
                      ["juridica", "Jurídica"],
                      ["fisica", "Física"],
                      ["outros", "Outros"],
                    ] as const
                  ).map(([value, label]) => (
                    <label className="flex items-center gap-2 text-sm" key={value}>
                      <input
                        checked={personType === value}
                        name="agenda-client-person-type"
                        onChange={() => {
                          setPersonType(value);
                          setForm((current) => ({ ...current, document: "" }));
                          setDocumentWarning(null);
                        }}
                        type="radio"
                        value={value}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="agenda-client-name">Nome *</Label>
                <Input
                  aria-invalid={nameError ? true : undefined}
                  id="agenda-client-name"
                  onChange={(event) => setField("name", event.target.value)}
                  value={form.name}
                />
                {nameError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {nameError}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label htmlFor="agenda-client-document">
                  {personType === "juridica"
                    ? "CNPJ *"
                    : personType === "fisica"
                      ? "CPF *"
                      : "Documento"}
                </Label>
                <Input
                  id="agenda-client-document"
                  onBlur={handleDocumentBlur}
                  onChange={(event) =>
                    setField("document", maskDocument(event.target.value, personType))
                  }
                  value={form.document}
                />
                {documentWarning ? (
                  <p className="text-sm text-warning" role="status">
                    {documentWarning}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label htmlFor="agenda-client-rg">RG</Label>
                <Input
                  id="agenda-client-rg"
                  onChange={(event) => setField("rg", event.target.value)}
                  value={form.rg}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="agenda-client-birth">Data de nascimento</Label>
                <Input
                  id="agenda-client-birth"
                  onChange={(event) => setField("birthDate", event.target.value)}
                  type="date"
                  value={form.birthDate}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="agenda-client-cep">CEP *</Label>
                <Input
                  id="agenda-client-cep"
                  onChange={(event) => setField("cep", maskCep(event.target.value))}
                  value={form.cep}
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="agenda-client-address">Endereço *</Label>
                <Input
                  id="agenda-client-address"
                  onChange={(event) => setField("address", event.target.value)}
                  value={form.address}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="agenda-client-number">Número</Label>
                  <Input
                    id="agenda-client-number"
                    onChange={(event) => setField("number", event.target.value)}
                    value={form.number}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="agenda-client-complement">Complemento</Label>
                  <Input
                    id="agenda-client-complement"
                    onChange={(event) => setField("complement", event.target.value)}
                    value={form.complement}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="agenda-client-district">Bairro</Label>
                <Input
                  id="agenda-client-district"
                  onChange={(event) => setField("district", event.target.value)}
                  value={form.district}
                />
              </div>

              <div className="grid grid-cols-[1fr_5rem] gap-4">
                <div className="space-y-2">
                  <Label htmlFor="agenda-client-city">Cidade</Label>
                  <Input
                    id="agenda-client-city"
                    onChange={(event) => setField("city", event.target.value)}
                    value={form.city}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="agenda-client-uf">UF</Label>
                  <Input
                    id="agenda-client-uf"
                    maxLength={2}
                    onChange={(event) =>
                      setField("uf", event.target.value.toUpperCase())
                    }
                    value={form.uf}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="agenda-client-phone">Telefone / Celular</Label>
                <Input
                  id="agenda-client-phone"
                  onChange={(event) => setField("phone", maskPhone(event.target.value))}
                  value={form.phone}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="agenda-client-phone2">Telefone fixo</Label>
                <Input
                  id="agenda-client-phone2"
                  onChange={(event) => setField("phone2", maskPhone(event.target.value))}
                  value={form.phone2}
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="agenda-client-note">Observações do cliente</Label>
                <Textarea
                  id="agenda-client-note"
                  onChange={(event) => setField("note", event.target.value)}
                  value={form.note}
                />
              </div>

              <div className="flex gap-2 sm:col-span-2">
                <Button disabled={isSaving} type="submit">
                  {isSaving ? "Gravando…" : "Gravar"}
                </Button>
                <Button
                  onClick={() => {
                    setFormOpen(false);
                    setEditing(null);
                  }}
                  type="button"
                  variant="outline"
                >
                  Cancelar
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Excluir"
          description={`Excluir o cliente "${deleteTarget.name}"? Clientes com compromissos não podem ser excluídos.`}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void handleDelete()}
          title="Excluir cliente"
        />
      ) : null}

      <Badge className="sr-only" variant="outline">
        {clients.length} cliente(s)
      </Badge>
    </section>
  );
}
