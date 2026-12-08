# Instruções do agente — NewSiacDbManager

## Escopo

- Altere apenas `C:\MyProjeto\SiacDBManager\NewSiacDbManager`.
- “Projeto old”, “projeto antigo” e “projeto Delphi” significam
  `C:\MyProjeto\SiacDBManager`; consulte-o somente como referência.
- Altere o projeto antigo apenas se o usuário pedir explicitamente.

## Ferramentas e comandos

- Use **npm** e respeite `package-lock.json` (Node.js ≥ 24.15, npm ≥ 11.12).
- Teste focal: `npm run test:run -- src/caminho/arquivo.test.tsx`.
- Lint focal: `npx eslint src/caminho/arquivo.tsx`.
- Validação geral: `npm run test:run`, `npm run lint`,
  `npm run typecheck` e `npm run build`.
- App desktop: `npm run tauri:dev`.
- Não gere instalador (`npm run tauri:build`) sem pedido explícito.

## Arquitetura e segurança

- React acessa o backend somente por `src/infrastructure/tauri/commands.ts` e
  `events.ts`; não envie SQL arbitrário nem acesse banco diretamente pelo WebView.
- Consultas SQL e operações Oracle ficam em comandos Rust nomeados.
- Não exponha credenciais, SQL com valores ou dados sensíveis em mensagens ou logs.
- Preserve confirmações e auditoria nas operações destrutivas.

## Interface

- Respeite o tema e a fonte escolhidos; use tokens existentes, sem paletas fixas.
- Use `src/components/ui/data-grid.tsx` para tabelas. Consulte
  `docs/design-system.md` para o padrão visual.
- Mantenha carregamento, vazio, erro e ações nas páginas que usam os componentes.

## Referências

- Arquitetura: `docs/architecture.md`
- Segurança: `docs/security.md`
- Desenvolvimento e configuração: `docs/development.md`

## Tratamento de Erros Oracle (Obrigatório)

Toda operação executada no Oracle Database (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `MERGE`, `PROCEDURES`, `FUNCTIONS`, DDL e transações) deve preservar e apresentar o erro original retornado pelo banco.

**Regras obrigatórias:**

1. **Rust (Backend):** capturar e preservar o código Oracle (`ORA-XXXXX`) e a mensagem original retornada pelo driver, sem sobrescrever ou descartar informações.
2. **Comunicação Tauri:** propagar o erro original ao frontend React, mantendo código e mensagem.
3. **React (Frontend):** apresentar a mensagem original do Oracle ao usuário, permitindo sua leitura e cópia.
4. **Proibido:** substituir erros Oracle por mensagens genéricas, ignorar exceções ou retornar sucesso quando uma operação falhar.
5. **Transações:** executar rollback quando necessário e preservar o erro original.
6. **Segurança:** não expor credenciais, senhas, tokens ou dados sensíveis.

**Diretriz:** toda implementação que acessar o Oracle deve seguir esse padrão, garantindo que qualquer falha seja apresentada com a mensagem original do banco para diagnóstico e correção.

## Commit Attribution

- Faça commit somente quando solicitado; use atribuição verdadeira do modelo e
  nunca invente um endereço de coautoria.
