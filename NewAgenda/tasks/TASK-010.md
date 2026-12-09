# TASK-010 — Gate de acesso ao menu Agenda (sem login de usuário)

1. **Identificador:** TASK-010
2. **Título:** Tela de desbloqueio da Agenda: pedir a senha do módulo ao abrir o menu
3. **Descrição:** Ao navegar para a rota `agenda` (slot já existente em `src/app/routes.ts`): se **não** houver senha definida → entrar direto e oferecer criar a senha (link p/ o formulário da TASK-009); se houver → mostrar tela de desbloqueio (campo de senha + Entrar) antes do conteúdo, verificando via command `verify_agenda_password`; sucesso libera a sessão **no backend** (memória do processo, TASK-005) e o conteúdo; falha mostra erro genérico ("Senha inválida") sem revelar detalhes. Incluir ação "Definir/alterar/remover senha da Agenda" acessível já desbloqueado (formulário da TASK-009) e aviso de que não há recuperação. **Não** é tela de login: sem usuário, sem lista de usuários, sem sessão persistida em disco. O gate real é no backend (commands de dados bloqueados sem desbloqueio — TASK-005); esconder a tela sem isso não conta como aceite.
4. **Justificativa técnica:** D2/D2.1 (`decisions.md`); guarda de rota existente em `AppShell.handleNavigate` é o molde de UX (autoridade no backend, como nas rotas Oracle).
5. **Referência aos fontes do Agenda:** **nenhum** — a origem tinha login de usuário (`02` §3), rejeitado por D2. O único paralelo conceitual é "algo antes do menu principal", sem portar comportamento.
6. **Referência às capturas:** nenhuma (sem equivalente na origem — `01` §6).
7. **Arquivos/componentes no destino:** `src/features/agenda/AgendaLock.tsx`/`AgendaPasswordForm.tsx`, store `src/stores/agenda-access-store.ts`, guarda em `src/components/layout/AppShell.tsx` (molde `handleNavigate`) + cooperação de `src/app/App.tsx`; sessão em memória no `AppState` (Rust).
8. **Backend (Rust):** flag de desbloqueio por processo + expiração só no encerramento do app (sem timeout inventado); commands de dados checam a flag (TASK-005).
9. **Frontend (React):** tela de desbloqueio + formulário de senha; senha limpa do estado após cada tentativa; `aria-live` p/ o erro; foco inicial no campo.
10. **Dependências:** TASK-009. Desbloqueia TASK-011/012 na prática (sem senha definida, não bloqueia nada).
11. **Critérios de aceite:**
    - [ ] Sem senha definida: Agenda abre direto; com senha: abre bloqueada pedindo a senha;
    - [ ] Senha certa desbloqueia e os commands de dados funcionam; errada mantém bloqueado (UI **e** backend);
    - [ ] Chamar command de dados direto do backend sem desbloquear falha (teste);
    - [ ] Definir/alterar/remover pelo formulário funciona e persiste (hash, TASK-009);
    - [ ] Reiniciar o app volta a pedir a senha (sessão não persistida);
    - [ ] Testes Vitest/Rust verdes.
12. **Cenários de validação:** primeiro acesso (criar senha) → sair/voltar ao menu (pede) → desbloquear → usar → reiniciar (pede de novo); remover a senha exige a atual; acessar outra rota (ex.: Diagnóstico) **não** pede a senha da Agenda.
13. **Status:** Concluída
