# TASK-007 — Clientes: consulta, cadastro e seletor reutilizável

1. **Identificador:** TASK-007
2. **Título:** Página de clientes (busca nome/endereço, criar/editar/excluir) e modo seletor p/ o agendamento
3. **Descrição:** Página em `src/features/agenda/` (ou rota filha conforme desenho da TASK-011) com: campo de busca (Enter/botão → Q1 por nome **ou** endereço), grades `DataGrid` (`Cód.|Nome|Endereço`), ações explícitas Editar/Excluir por linha (excluir com `ConfirmDialog` — nunca só DELETE/duplo-clique), "Novo Cliente", e formulário com os campos de `02` §4.2 (tipo de pessoa só UI/máscara; telefones contato→`nr_telefone`, fixo→`nr_telefone2` como na origem). Modo **seletor**: componente reutilizável que devolve `{id,nome,telefone,celular}` ao chamador (agendamento/relatórios), sem globais entre telas. Estados carregando/vazio/erro na página; erro inline com `normalizeIpcError` + detalhe copiável.
4. **Justificativa técnica:** `02` §4; `04` §7 (consulta+seletor na mesma base); destino exige ações visíveis em destrutivos.
5. **Referência aos fontes do Agenda:** `unit_cliente_consulta` (Q1, `btn_selecionaClick`, DblClick/DEL) e `unit_cliente_cadastro` (grava Q2/Q3, validações `OnExit`) — `03` §6.
6. **Referência às capturas:** `01` §3.5 (cadastro) e §3.6 (consulta c/ rodapé DELETE/duplo-clique — substituir por ações).
7. **Arquivos/componentes no destino:** `src/features/agenda/ClientsPage.tsx`, `ClientForm.tsx`, `ClientSelector.tsx` (nomes conforme pasta), via `commands.ts` (TASK-005) e componentes da TASK-006; `DataGrid` obrigatório.
8. **Backend (Rust):** nenhum command novo (TASK-005); revalidação no service (TASK-003).
9. **Frontend (React):** páginas/componentes acima; CEP externo **só** se D6=sim (senão campo manual com máscara); nascimento inválida bloqueia por campo (`StrToDate` sem proteção da origem **não** reproduzir).
10. **Dependências:** TASK-005, TASK-006. Desbloqueia TASK-011/012/013.
11. **Critérios de aceite:**
    - [ ] Busca por nome e por endereço (Q1) retornam a grade; vazio/erro tratados;
    - [ ] Criar/editar persistem os 15 campos (exceto tipo de pessoa, não persistido) e voltam à lista atualizada;
    - [ ] Excluir exige confirmação e falha com diagnóstico se houver agendamento (FK), sem sumir silenciosamente;
    - [ ] Seletor devolve id+telefones ao agendamento sem estado global;
    - [ ] Testes Vitest da página (mock de `commands`) verdes.
12. **Cenários de validação:** buscar termo que casa só endereço; editar cliente mantendo o mesmo registro (não duplicar — antiestado-vazado de `03` §8.5); excluir cliente com agendamento (erro original visível); "novo" após editar não vira update.
13. **Status:** Concluída
