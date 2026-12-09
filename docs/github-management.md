# Gestão do desenvolvimento com GitHub

Este documento descreve a estrutura de gerenciamento no GitHub do
**NewSiacDbManager**. As regras normativas são as seções 7 a 10 do
[`AGENTS.md`](../AGENTS.md) deste projeto; este arquivo apenas operacionaliza
essas regras. Em caso de divergência, vale o `AGENTS.md`.

## Onde fica a estrutura

O repositório Git é a raiz `C:\MyProjeto` (remote
`MaaarcusVinicius/MyProject`) e este projeto é a subpasta
`SiacDBManager/NewSiacDbManager`. O GitHub só reconhece templates e workflows
em `.github/` na **raiz do repositório**, portanto a estrutura fica em
`C:\MyProjeto\.github\`:

| Arquivo | Função |
| --- | --- |
| `.github/ISSUE_TEMPLATE/config.yml` | Desabilita Issues em branco (`blank_issues_enabled: false`), alinhado ao §7 |
| `.github/ISSUE_TEMPLATE/feature.md` | Template de nova funcionalidade |
| `.github/ISSUE_TEMPLATE/bugfix.md` | Template de correção de defeito |
| `.github/ISSUE_TEMPLATE/improvement.md` | Template de melhoria |
| `.github/ISSUE_TEMPLATE/refactor.md` | Template de refatoração |
| `.github/pull_request_template.md` | Template de PR (§8/§9) |
| `.github/workflows/newsiacdbmanager-ci.yml` | CI Windows escopado a este projeto |

A criação dessa pasta na raiz é a única exceção ao escopo do §1 do
`AGENTS.md`, autorizada explicitamente pelo usuário para esta tarefa; todo o
restante do projeto continua restrito a `SiacDBManager/NewSiacDbManager`.

## Fluxo de trabalho

1. **Issue primeiro (§7).** Toda implementação, correção, melhoria ou
   refatoração nasce de uma Issue criada a partir de um dos templates. Antes
   de implementar, a Issue precisa ter descrição, escopo, restrições,
   dependências e critérios de aceite compreensíveis. Funcionalidades
   extensas são divididas em Issues menores e relacionadas.
2. **Plano antes do código (§7).** Analisar código e documentação, identificar
   módulos afetados e riscos, e apresentar plano técnico objetivo (etapas,
   arquivos/módulos, testes previstos) antes de alterar código.
3. **Branch por Issue (§8).** Uma branch específica por Issue:

   | Tipo | Padrão | Template |
   | --- | --- | --- |
   | Feature | `feature/<numero>-<descricao>` | `feature.md` |
   | Correção | `bugfix/<numero>-<descricao>` | `bugfix.md` |
   | Melhoria | `improvement/<numero>-<descricao>` | `improvement.md` |
   | Refatoração | `refactor/<numero>-<descricao>` | `refactor.md` |

   Não trabalhar diretamente na branch principal, salvo autorização explícita.
4. **Implementação somente no escopo aprovado (§7).** Ampliações de escopo,
   módulos não relacionados ou mudanças arquiteturais exigem explicação de
   impacto e autorização prévia.
5. **Validação e relatório (§9).** Executar testes focais e validações
   pertinentes (e as gerais quando escopo/ambiente permitirem), informando
   comandos e resultados reais. Nunca declarar como concluído o que não foi
   executado ou comprovado.
6. **Pull Request (§8).** Abrir PR a partir do template, relacionando a Issue
   (`Closes #<numero>`) e descrevendo objetivo, alterações, arquivos
   impactados, testes executados e pendências.
7. **Conclusão (§8/§10).** Sem autorização explícita: não criar commits, não
   fazer merge, não fechar Issues e não integrar nada à branch principal.
   Autorização para analisar/planejar não implica autorização para
   implementar; implementar não implica autorizar commit/merge/fechamento.

## Labels sugeridas

Os templates atribuem labels `type:*`. Labels não são versionáveis como
arquivo no GitHub: criá-las no repositório remoto é ação sobre o remoto e
depende de autorização explícita (§10) — ainda **não criadas**. Enquanto não
existirem, o GitHub apenas não aplicará a label do template.

| Label | Uso |
| --- | --- |
| `type:feature` | Nova funcionalidade (`feature.md`) |
| `type:bugfix` | Correção de defeito (`bugfix.md`) |
| `type:improvement` | Melhoria (`improvement.md`) |
| `type:refactor` | Refatoração (`refactor.md`) |
| `area:oracle` | Conexão/consultas Oracle, backend Rust |
| `area:dba` | Módulo DBA Oracle |
| `area:overview` | Visão geral/Home |
| `area:agenda` | Agenda |
| `area:backup-restore` | Backup e restauração |
| `area:appearance` | Aparência/temas |
| `area:diagnostics` | Diagnóstico técnico |
| `area:ui` | Componentes e design system |
| `area:infra` | Infraestrutura Tauri (`src/infrastructure/tauri/`) |
| `area:docs` | Documentação |
| `area:tests` | Testes |
| `area:security` | Segurança/auditoria |

As áreas espelham `src/features/` (`agenda`, `appearance`, `backup-restore`,
`dba`, `diagnostics`, `oracle`, `overview`) e as camadas existentes.

## CI — `newsiacdbmanager-ci.yml`

Workflow na raiz do repositório, com gatilhos (`push` para `main`,
`pull_request` e `workflow_dispatch`) restritos por `paths` a
`SiacDBManager/NewSiacDbManager/**` e ao próprio workflow — alterações nos
demais projetos do repositório não disparam esta validação.

Em `windows-latest`, com Node 24 e Rust 1.94 (`x86_64-pc-windows-msvc`,
`rustfmt`, `clippy`), executando os comandos do §2 do `AGENTS.md` a partir da
pasta do projeto:

```powershell
npm ci
npm run typecheck
npm run lint
npm run test:run
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features
```

O workflow é apenas a definição versionada: só será executado no GitHub após
push autorizado. Na primeira execução remota, confirmar se o runner possui
todas as dependências nativas dos passos Rust/Tauri (MSVC, Windows SDK,
WebView2 e cliente Oracle quando exigido em build/link); falhas desse tipo
devem ser tratadas como pendência de CI, não como falha de código sem
evidência.

## Segurança nas comunicações

Issues, PRs e commits seguem o §3/§6 do `AGENTS.md`: nunca incluir
credenciais, senhas, tokens, SQL com valores, logs com dados sensíveis ou
identidade/endereço de coautoria inventados (§8). Erros Oracle devem ser
registrados com código `ORA-XXXXX` e mensagem original, sanitizados apenas
quanto a dados sensíveis.

## Pendências fora do código

- Criar remotamente as labels acima (ação no GitHub; requer autorização e,
  quando disponível, `gh`/API) — §10.
- Executar o workflow pela primeira vez após o push autorizado e registrar o
  resultado na Issue correspondente — §9.
- Proteção da branch principal (required checks/reviews) é configuração do
  GitHub, não arquivo do repositório; depende de decisão/autorização do
  usuário.
