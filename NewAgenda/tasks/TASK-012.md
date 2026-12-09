# TASK-012 — Criar compromisso livre (profissional ou pessoal)

1. **Identificador:** TASK-012
2. **Título:** Formulário de novo compromisso: tipo, período livre, cliente/profissional ou título pessoal
3. **Descrição:** Formulário único (sem wizard de slots da origem): **Tipo** (Profissional/Pessoal) → **Início/Fim** livres (datetime; fim ≥ início validado por campo) → se profissional: profissional (combo da TASK-008; ⚠️ obrigatório conforme `decisions.md`) + cliente opcional via seletor da TASK-007 (nome/telefones exibidos, não persistidos — só o id) → se pessoal: **Título** obrigatório → Observação. Ao confirmar, o service valida sobreposição (mesmo profissional em intervalo sobreposto bloqueia; pessoal não bloqueia — TASK-003) e insere; conflito/erro mostram o diagnóstico. Sucesso volta à TASK-011 já com o item. **Sem edição** (D5 pendente): nenhum botão/link de editar compromisso nesta entrega.
4. **Justificativa técnica:** D4 (`decisions.md`) substitui o wizard 1-2-3 + seletor de slots da origem (`02` §7.3/§7.5) por horário livre dos dois tipos.
5. **Referência aos fontes do Agenda:** campos de `unit_agendamento` (profissional/cliente/observação) e regra de conflito Q14 como **antecedente** — a regra nova é sobreposição (TASK-003), não a igualdade exata da origem.
6. **Referência às capturas:** `01` §3.3 (wizard da origem — layout superado por D4) e §3.4 (seletor de horário ocupado — substituído pela validação de sobreposição com mensagem).
7. **Arquivos/componentes no destino:** `src/features/agenda/NewAppointmentDialog.tsx` (ou fragmento de página na pasta `agenda/`), reusando `ClientSelector` (TASK-007) e combo de profissionais (TASK-008); componentes da TASK-006.
8. **Backend (Rust):** nenhum command novo (criar na TASK-005); `fim ≥ início` e sobreposição no service.
9. **Frontend (React):** formulário condicional por tipo (campos de cliente/profissional somem/desabilitam em pessoal — não enviar ids nulos disfarçados de 0); datetimes em `input[type=datetime-local]` nativo estilizado (sem lib nova de calendário).
10. **Dependências:** TASK-007, TASK-008, TASK-011.
11. **Critérios de aceite:**
    - [ ] Criar compromisso profissional com profissional (+cliente opcional) e pessoal só com título — ambos aparecem na TASK-011;
    - [ ] Sobreposição do mesmo profissional é rejeitada com mensagem clara (e nada é inserido); horário livre do mesmo profissional e pessoal sobreposto são aceitos;
    - [ ] `fim < início` bloqueia por campo; pessoal sem título bloqueia;
    - [ ] Nenhum campo de edição de compromisso existente na UI (D5 pendente);
    - [ ] Testes Vitest do formulário verdes.
12. **Cenários de validação:** profissional 09:00–10:00 criado; tentar 09:30–10:30 p/ o mesmo profissional (bloqueia); 10:00–11:00 encostado (libera, conforme convenção da TASK-003); pessoal 09:30–10:30 (libera); trocar tipo no meio do form (campos FK somem e não vazam na submissão).
13. **Status:** Concluída
