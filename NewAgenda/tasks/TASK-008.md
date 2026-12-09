# TASK-008 — Profissionais: cadastro e lista

1. **Identificador:** TASK-008
2. **Título:** Página de profissionais (formulário + lista na mesma tela, como na origem)
3. **Descrição:** Página com `Nome Profissional *`, `Especialidade *`, `Celular` (máscara) no topo e `DataGrid` (`Cód.|Nome|Especialidade`) abaixo, ações Gravar/Cancelar-equivalentes e Editar/Excluir por linha com confirmação (substituindo o "pressione DELETE" da origem). Gravação normaliza maiúsculas e contato só-dígitos (service). Exibir também a forma `nome - especialidade` (`ds_profissional2`, Q5) nos combos dos seletores do agendamento.
4. **Justificativa técnica:** `02` §5; tela única cadastro+lista é o comportamento comprovado (`unit_profissionais`); antiestado-vazado do singleton (`03` §8.5) corrigido por estado explícito.
5. **Referência aos fontes do Agenda:** `unit_profissionais.pas` (Q5/Q6/Q7, `btn_confirmaClick`/`DblClick`/`KeyDown`), `classe.profissionais.fnc_consulta` (coluna computada MySQL).
6. **Referência às capturas:** `01` §3.7 (tela recortada; título "CADASTRO PROFISSIONAIS" [sic] — no destino usar grafia correta sem prometer fidelidade ortográfica).
7. **Arquivos/componentes no destino:** `src/features/agenda/ProfessionalsPage.tsx` (+ form), `DataGrid`, componentes da TASK-006, commands da TASK-005.
8. **Backend (Rust):** nenhum command novo; normalização já no service (TASK-003).
9. **Frontend (React):** página acima; "novo" sempre insere (id zerado explicitamente ao abrir).
10. **Dependências:** TASK-005, TASK-006. Desbloqueia TASK-011/012.
11. **Critérios de aceite:**
    - [ ] Criar/editar/excluir conforme `02` §5, com confirmação na exclusão e erro de FK preservado se houver agendamento;
    - [ ] Nome/especialidade em maiúsculas e contato só-dígitos persistidos;
    - [ ] Lista recarrega após gravar/excluir; vazio/erro/carregando tratados;
    - [ ] Testes Vitest verdes.
12. **Cenários de validação:** editar e depois "novo" (não pode atualizar o anterior); excluir profissional com agendamento (bloqueio + diagnóstico); combo do agendamento mostra `NOME - ESPECIALIDADE`.
13. **Status:** Concluída
