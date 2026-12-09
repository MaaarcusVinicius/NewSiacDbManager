# TASK-006 — Componentes de formulário e máscaras/validação (frontend)

1. **Identificador:** TASK-006
2. **Título:** Criar a base visual de formulários do Agenda (input/select/textarea/label) sem paleta fixa
3. **Descrição:** Criar em `src/components/ui/` os componentes que hoje não existem (`form-field`/`label`, `input`, `select`, `textarea`) no padrão shadcn/base-nova + tokens (`--radius-control`, `border-input`, foco `ring-ring`), com `aria-label`/`aria-invalid` e mensagem de erro por campo (`role="alert"`). Helpers puros testáveis (`src/features/agenda/`): máscaras/validação **só** das regras comprovadas — CPF/CNPJ por tipo de pessoa (mascarar; validar dígitos como aviso, não bloqueio — `02` §4.3), CEP máscara, telefones, data `DD/MM/YYYY` tipada, `fnc_sonumeros` equivalente. Sem lib nova de formulário/validação (molde: HTML5 + validação local por feature, revalidação no Rust).
4. **Justificativa técnica:** destino não tem esses componentes (`04` §1); criá-los uma vez evita repetir classes nativas nos 4 cadastros. Tokens obrigatórios (`docs/design-system.md`; proibido hex fixo).
5. **Referência aos fontes do Agenda:** campos/máscaras de `unit_cliente_cadastro` (máscaras `!99.999.999/9999-99`, `!99999-999`, telefones), `medt_dt_nascimento`, combos hora/minuto (`02` §4–§7); `ACBrValidador` só avisa.
6. **Referência às capturas:** `01` §3.5 (máscaras e `*`), §3.8 (`PasswordChar`), §4 (padrão de botões) — obrigatoriedade efetiva vem de `02` §10.1, não do `*` visual.
7. **Arquivos/componentes no destino:** `src/components/ui/{input,textarea,select,label}.tsx` (nomes finais conforme convenção shadcn do repo) + `src/features/agenda/form-models.ts` (+ testes) + estilos utilitários existentes em `src/styles/index.css`.
8. **Backend (Rust):** nenhuma alteração (revalidação já na TASK-003).
9. **Frontend (React):** componentes/helpers + testes Vitest colocalizados; foco visível, `prefers-reduced-motion` herdado dos estilos atuais.
10. **Dependências:** TASK-002 (só p/ confirmar campos; pode andar em paralelo à TASK-003). Bloqueia TASK-007…013.
11. **Critérios de aceite:**
    - [ ] Componentes usam só tokens do tema (verificado nos dois temas claro/escuro ou por leitura de classes);
    - [ ] Máscara CPF↔CNPJ alterna por tipo de pessoa e limpa o campo (comportamento de `Tipo_PessoaClick`);
    - [ ] Validação de documento **não bloqueia** gravação (só aviso), como na origem; data inválida bloqueia com mensagem por campo;
    - [ ] Senha com `type="password"`, sem pré-preenchimento de segredo;
    - [ ] `npm run test:run -- src/components/ui` verde.
12. **Cenários de validação:** trocar Jurídica→Física (máscara muda e limpa); CPF com dígito inválido (aviso, grava); data `31/02/2026` (erro por campo); navegação por teclado com foco visível.
13. **Status:** Concluída
