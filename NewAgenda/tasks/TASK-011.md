# TASK-011 — Consulta unificada de compromissos (profissional + pessoal)

1. **Identificador:** TASK-011
2. **Título:** Preencher a `AgendaPage` placeholder: lista/calendário de compromissos livres dos dois tipos
3. **Descrição:** Substituir o placeholder de `src/features/agenda/AgendaPage.tsx` por uma consulta **unificada** (D4): filtros por período (de/até), tipo (todos/profissional/pessoal), profissional e cliente (quando aplicável); lista em `DataGrid` (início, fim, tipo, título/cliente, profissional, observação) ordenada por início, com compromissos pessoais e profissionais **juntos** na mesma visão. Sem grade fixa de slots 08:00–17:45 (superada por D4; a consulta de sobreposição é do service, TASK-003/004). Ações: "Novo compromisso" (TASK-012) em destaque; excluir por linha com confirmação + reconsulta (nunca só por teclado). Sem edição (D5 pendente). Respeita o gate da TASK-010.
4. **Justificativa técnica:** D4 (`decisions.md`); slot de navegação `agenda` já existe — reusar, não duplicar rota.
5. **Referência aos fontes do Agenda:** filtros/grade de `unit_agenda` (Q12/Q13) e a disposição "filtros no topo + grade dominante" — **comportamento de slots fixos superado por D4**, não reproduzir `fnc_montar_agenda`.
6. **Referência às capturas:** `01` §3.2 (imagens 2/3 — mesma tela de consulta da origem; servem de referência de layout filtros+grade, não do conteúdo).
7. **Arquivos/componentes no destino:** `src/features/agenda/AgendaPage.tsx` (reescrever), subcomponentes de filtro/lista na mesma pasta; rota existente; `DataGrid` obrigatório; badge/indicador de tipo com tokens do tema (sem cor fixa por tipo inventada fora dos tokens).
8. **Backend (Rust):** nenhum command novo (listar/excluir na TASK-005); filtros tipados no service.
9. **Frontend (React):** página acima; estados carregando/vazio/erro explícitos; distinção de tipo por **texto** (não só cor — acessibilidade).
10. **Dependências:** TASK-007, TASK-008, TASK-010. Desbloqueia TASK-012.
11. **Critérios de aceite:**
    - [ ] Lista compromissos profissionais e pessoais juntos, ordenados por início; filtro por tipo/período/profissional/cliente funciona;
    - [ ] Compromisso pessoal aparece com seu título e sem cliente/profissional (não some por ser pessoal);
    - [ ] Excluir exige confirmação, recarrega a lista e registra auditoria (TASK-004);
    - [ ] Sem senha definida abre direto; com senha, respeita o gate (TASK-010);
    - [ ] Testes Vitest verdes.
12. **Cenários de validação:** período com mistura profissional+pessoal (ordem por início); filtro só-pessoal; período vazio (mensagem explícita); excluir abre confirmação e o item sai da lista sem trocar de tela.
13. **Status:** Concluída
