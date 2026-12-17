# Instruções do agente — NewSiacDbManager

## 1. Escopo do projeto

- Altere somente `C:\SiacDBManager\NewSiacDbManager` (raiz deste repositório).
- “Projeto old”, “projeto antigo” e “projeto Delphi” referem-se ao legado em `C:\SiacDBManager`; consulte-o apenas como referência.
- Altere o projeto antigo somente mediante solicitação explícita do usuário.

## 2. Ambiente e comandos

- Utilize **npm** e respeite o `package-lock.json`.
- Requisitos: Node.js ≥ 24.15 e npm ≥ 11.12.
- Teste focal: `npm run test:run -- src/caminho/arquivo.test.tsx`.
- Lint focal: `npx eslint src/caminho/arquivo.tsx`.
- Validação geral:
  - `npm run test:run`
  - `npm run lint`
  - `npm run typecheck`
  - `npm run build`
- Testes Rust: `cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features`.
- Formatação Rust: `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`.
- Análise estática Rust: `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings`.
- Execute o aplicativo desktop com `npm run tauri:dev`.
- Não gere instalador com `npm run tauri:build` sem solicitação explícita.

## 3. Arquitetura e segurança

- O React acessa o backend somente por `src/infrastructure/tauri/commands.ts` e `events.ts`.
- Não execute SQL arbitrário nem acesse o banco diretamente pelo WebView.
- Consultas SQL e operações Oracle devem ficar em comandos Rust nomeados.
- Não exponha credenciais, senhas, tokens, SQL com valores ou dados sensíveis em mensagens ou logs.
- Preserve as confirmações e a auditoria nas operações destrutivas.

## 4. Interface

- Respeite o tema e a fonte selecionados; utilize os tokens existentes, sem paletas fixas.
- Utilize `src/components/ui/data-grid.tsx` para tabelas.
- Consulte `docs/design-system.md` para seguir o padrão visual.
- Nas páginas que utilizam componentes de interface, mantenha os estados de carregamento, vazio, erro e ações.

## 5. Referências do projeto

- Arquitetura: `docs/architecture.md`
- Segurança: `docs/security.md`
- Desenvolvimento e configuração: `docs/development.md`
- Design system: `docs/design-system.md`

Consulte a documentação pertinente antes de alterar a área correspondente. Não presuma comportamentos que não estejam documentados ou implementados.

## 6. Tratamento de erros Oracle — obrigatório

Toda operação no Oracle Database — `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `MERGE`, procedures, functions, DDL e transações — deve preservar e apresentar o erro original retornado pelo banco.

1. **Rust (backend):** capture e preserve o código Oracle (`ORA-XXXXX`) e a mensagem original do driver, sem descartar ou sobrescrever informações.
2. **Tauri:** propague o código e a mensagem originais ao frontend.
3. **React (frontend):** apresente a mensagem original do Oracle ao usuário, permitindo leitura e cópia.
4. **Proibições:** não substitua erros Oracle por mensagens genéricas, não ignore exceções e não retorne sucesso quando uma operação falhar.
5. **Transações:** execute rollback quando necessário e preserve o erro original.
6. **Segurança:** nunca exponha credenciais, senhas, tokens ou outros dados sensíveis.

Essa diretriz se aplica a toda implementação que acessar o Oracle. A interface pode sanitizar informações sensíveis, mas não deve ocultar o código nem a mensagem Oracle necessários ao diagnóstico.

## 7. Gestão do desenvolvimento com GitHub Issues

- Toda implementação, correção, melhoria ou refatoração deve estar vinculada a uma Issue do GitHub.
- Antes de iniciar, consulte a Issue e compreenda sua descrição, escopo, restrições, dependências e critérios de aceite.
- Se não houver Issue ou se ela estiver incompleta, solicite a criação, identificação ou esclarecimento antes de implementar.
- Analise o código e a documentação existentes; identifique os módulos impactados e possíveis riscos.
- Antes de alterar o código, apresente um plano técnico objetivo com etapas, arquivos ou módulos afetados e testes previstos.
- Implemente somente o escopo aprovado. Não invente requisitos, regras de negócio ou comportamentos.
- Se surgir necessidade de ampliar o escopo, alterar módulos não relacionados ou mudar decisões arquiteturais, explique o impacto e solicite autorização.
- Divida funcionalidades extensas em Issues menores e relacionadas, quando isso facilitar a execução e a validação.
- Mantenha a Issue atualizada com informações relevantes sobre impedimentos, decisões e pendências, quando houver integração e autorização para isso.

## 8. Branches, Pull Requests e conclusão

- Utilize uma branch específica por Issue, seguindo o padrão:
  - `feature/<numero>-<descricao>`
  - `bugfix/<numero>-<descricao>`
  - `improvement/<numero>-<descricao>`
  - `refactor/<numero>-<descricao>`
- Não trabalhe diretamente na branch principal, salvo autorização explícita.
- Ao preparar um Pull Request, relacione a Issue e descreva objetivo, alterações, arquivos impactados, testes executados e pendências.
- Não faça merge, não feche Issues e não integre alterações à branch principal sem autorização explícita.
- Não crie commits sem solicitação explícita do usuário.
- Não invente autoria, identidade ou endereço de coautoria em commits.
- O comando abreviado **“feche issue”** significa executar, em sequência: criar o commit das alterações, fazer push da branch, fazer merge na branch principal, fazer push da branch principal, apagar a branch (local e remota) e fechar a Issue no GitHub. Esse comando autoriza explicitamente todas essas ações para a Issue correspondente, sem nova confirmação. Se houver mais de uma Issue aberta ou houver dúvida sobre qual Issue encerrar, pergunte qual antes de executar.

## 9. Validação e relatório de entrega

Antes de considerar a implementação pronta:

- Execute os testes focais e as verificações pertinentes à alteração.
- Execute as validações gerais quando o escopo e o ambiente permitirem.
- Informe claramente quais comandos foram executados e seus resultados.
- Não declare testes, validações ou critérios de aceite como concluídos se não foram executados ou comprovados.
- Atualize a documentação técnica quando a implementação alterar arquitetura, comportamento, configuração ou procedimentos.
- Ao concluir, apresente um resumo com:
  - O que foi implementado.
  - Arquivos criados ou modificados.
  - Testes e validações executados, com resultados.
  - Critérios de aceite atendidos e pendentes.
  - Riscos, limitações ou decisões que dependem do usuário.

Se houver falha, bloqueio ou requisito ambíguo, informe objetivamente e não simule conclusão.

## 10. Regras de autorização

- A autorização para analisar ou planejar não implica autorização para implementar.
- A autorização para implementar não implica autorização para criar commits, fazer merge ou fechar Issues.
- Solicite aprovação antes de ações que alterem o repositório remoto, a branch principal, configurações compartilhadas ou dados do usuário, quando não houver autorização explícita.
- Preserve todas as regras de escopo, segurança e auditoria definidas neste arquivo.

## 11. Estrutura de gerenciamento no GitHub

Complemento operacional das seções 7 a 10. O detalhamento completo está em
`docs/github-management.md`.

- Este projeto é a raiz do repositório Git `C:\SiacDBManager\NewSiacDbManager`
  (remote `MaaarcusVinicius/NewSiacDbManager`), isolado do antigo
  monorepo desde a migração da Issue #7 do repo antigo (subtree split).
  Como o GitHub só reconhece templates/workflows em `.github/` na raiz do
  repositório, a estrutura fica na raiz deste projeto, em `.github/`:
  - `ISSUE_TEMPLATE/config.yml` — Issues em branco desabilitadas; quatro
    templates (`feature.md`, `bugfix.md`, `improvement.md`, `refactor.md`)
    alinhados aos tipos de branch do §8.
  - `pull_request_template.md` — objetivo, alterações, arquivos impactados,
    testes executados, critérios de aceite, pendências e checklist §§3/6/8/9/10.
  - `workflows/newsiacdbmanager-ci.yml` — CI em `windows-latest` (Node 24,
    Rust stable), disparado por push/PR neste repositório, executando as
    validações do §2.
- A pasta `.github` está dentro do escopo do §1 (raiz deste projeto); qualquer
  alteração fora de `C:\SiacDBManager\NewSiacDbManager` — inclusive no legado
  em `C:\SiacDBManager` e na estrutura remanescente do repo antigo —
  continua dependendo de solicitação explícita.
- Labels `type:*`/`area:*` estão documentadas em `docs/github-management.md`;
  criá-las no repositório remoto é ação sobre o remoto e exige autorização
  (§10). O mesmo vale para proteção de branch e para executar o workflow
  (push) pela primeira vez.
- Em caso de divergência entre `docs/github-management.md` e este arquivo,
  prevalecem as regras deste arquivo (§§7 a 10).
