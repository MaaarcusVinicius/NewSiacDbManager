# 04 — Mapeamento de compatibilidade arquitetural

> **Origem:** Agenda Delphi/VCL/MySQL (ver `00`–`03`).
> **Destino:** NewSiacDbManager — React 19 + Tauri 2 + Rust (`docs/architecture.md`).
> **Método:** comparação fonte a fonte; nenhuma decisão em aberto é presumida —
> as decisões fundacionais estão em §6 e viram a **TASK-001** (bloqueante).
> **Estado:** concluído em 2026-12-09.
>
> **Atualização 2026-12-09 (decisões do usuário):** ver [`decisions.md`](decisions.md).
> D1 = SQLite local; D2 = sem login + senha do menu Agenda (D2.1); D3 =
> relatórios fora desta entrega; D4 = horário livre, compromissos
> profissionais e pessoais juntos; D5/D6 = pendentes com tratamento explícito.
> Onde §§3–4 abaixo descrevem MySQL/login/relatórios como possibilidades,
> **valem as decisions.md e as tasks revisadas**.

## 1. Arquitetura do destino (síntese verificada)

- **Camadas:** React → `src/infrastructure/tauri/` (`commands.ts`/`events.ts`/
  `errors.ts`, única fronteira de IPC) → command Tauri → Application (ports +
  Services genéricos) → Domain → Infrastructure (SQLx/SQLite local, crate
  `oracle` 0.6.3/ODPI-C, DPAPI, auditoria JSONL, migrations, tracing).
  **Nenhum SQL vindo do WebView**; SQL fixo no adapter Rust, valores bindados;
  **não usar o plugin SQL do Tauri** (`docs/architecture.md`).
- **Roteamento:** sem react-router — view-state Zustand (`src/app/routes.ts` +
  `src/stores/navigation-store.ts` + ternário em `src/app/App.tsx`); sidebar
  montada de `appRoutes`; guardas de sessão em `AppShell.handleNavigate`.
  **Já existe a rota `agenda`** (`routes.ts:21-25`, ícone `CalendarDays`) com
  página placeholder estática `src/features/agenda/AgendaPage.tsx` (48 linhas:
  Card "Compromissos" + estado vazio, sem command/store/DTO). **Reusar esse
  slot; não criar rota duplicada.**
- **Backend:** 27 commands nomeados (`src-tauri/src/lib.rs`, `generate_handler`
  + permissões espelhadas em `src-tauri/capabilities/default.json`, paridade
  testada). `AppState` agrega services por domínio sobre repositórios
  compartilhados (pool Oracle único de 1 conexão hoje).
- **Persistência atual:** SQLite local em `app_local_data_dir` (SQLx, feature
  `sqlite` apenas — verificado em `src-tauri/Cargo.toml:19`), migrations
  versionadas (hoje 2: fundação vazia + `saved_oracle_connections`);
  `schemaVersion` = nº de migrations. Senha salva só por ação explícita, BLOB
  DPAPI (`protection_version=1`), listagem sem segredo; sessão Oracle só em
  memória.
- **Erros:** diagnóstico Oracle original (código `ORA-xxxxx`/`DPI-xxxx` +
  mensagem do driver, **sem truncamento no código atual**) trafega
  Adapter → Application (`OracleDiagnostic`) → `IpcError.oracleError` →
  toast/diálogo copiável no React (`errors.ts: formatIpcErrorDetails`), com
  título amigável por código (`SAFE_MESSAGES`) e **redação** de segredos.
  Erro nunca vira sucesso silencioso. (Divergência doc × código:
  `docs/security.md:77-79` fala em limite de 512 caracteres; o código preserva a
  mensagem integral, com teste explícito — vale o código.)
- **Segurança:** **não há login de usuário do app** (sem tabela de usuários,
  hash, sessão ou papéis); a autorização atual é o privilégio da conta de banco
  digitada/salva. Sem plugin shell/fs/SQL exposto; CSP restritiva; confirmação
  + revalidação no backend + auditoria JSONL (sem SQL/senha) em toda operação
  destrutiva; falha de auditoria bloqueia avanço em criação de usuário.
- **UI:** 7 componentes em `src/components/ui/` (`button`, `card`, `badge`,
  `separator`, `data-grid`, `toast`, `backend-loading-overlay`) sobre
  `@base-ui/react` (não Radix) + Tailwind 4 + tokens do tema (44 temas, padrão
  SIAC; **proibido paleta fixa**). Tabelas **devem** usar
  `src/components/ui/data-grid.tsx` (props só de `table` + `aria-label`
  obrigatório; sem seleção/paginação embutidas). **Não existem** `input`,
  `select`, `textarea`, `label`, `dialog` genérico, `calendar`, `tabs` —
  formulários atuais usam `<input>` nativo com classes-token repetidas e
  diálogos artesanais por feature (molde `features/dba/components/ConfirmDialog`).
  Sem lib de formulário/validação (HTML5 + validação local/imperativa por
  feature; **revalidação sempre no Rust**), sem i18n (pt-BR hardcoded).
- **Testes:** Vitest colocalizado (23 arquivos) mockando `commands`/stores;
  Rust com fakes por módulo; E2E nativo Selenium/tauri-driver (só diagnóstico).
  Gates: `typecheck`, `lint`, `test:run`, `build`, `cargo test/fmt/clippy -D warnings`.

## 2. O que pode ser reaproveitado conceitualmente (sem copiar código Delphi)

| Conceito da origem | Equivalente no destino | Onde |
|---|---|---|
| Shell por ícones → navegação | Sidebar de `appRoutes` + view-state; slot `agenda` já existe | `src/app/routes.ts`, `src/stores/navigation-store.ts`, `src/app/App.tsx` |
| Grades de consulta (consultas/cadastros/horários) | `DataGrid` + estados na página (carregando/vazio/erro/ações) | `src/components/ui/data-grid.tsx`, `docs/design-system.md` |
| Modal genérico de mensagens/confirmação (`unit_mensagens`) | Toast (`components/ui/toast.tsx`) + diálogos de confirmação por feature (molde `ConfirmDialog`) | `src/components/ui/`, `src/features/dba/components/` |
| Tela de conexão ao abrir (sem conexão → configurar) | Fluxo de conexão/sessão existente (transitório + salvo DPAPI); guarda de rota quando aplicável | `src/features/oracle/`, `src/stores/oracle-session-store.ts`, `src-tauri/src/infrastructure/saved_oracle_connections.rs` |
| Confirmação em exclusões | Padrão obrigatório do destino: confirmação UI + **revalidação Rust** + auditoria JSONL | `docs/architecture.md`, `docs/security.md` |
| Erro original exibido (`Erro:=E.Message`) | **Princípio a preservar**: diagnóstico do banco (código+mensagem) até o diálogo copiável, sem credenciais/bind | `infrastructure/oracle.rs`, `src/infrastructure/tauri/errors.ts` |
| Auditoria (inexistente na origem além do logger morto) | JSONL por domínio (`dba-audit.jsonl`, `backup-restore-audit.jsonl`) como molde | `src-tauri/src/infrastructure/` |
| Jobs/eventos (inexistente na origem) | Molde backup-restore (registros, eventos `dominio://job-event`) — só se o desenho exigir | `src/stores/backup-restore-store.ts` |

## 3. O que precisa ser reimplementado (mesmo comportamento, nova stack)

| Funcionalidade da origem | Reimplementação no destino |
|---|---|
| Login por usuário/senha (`unit_login` + `fnc_valida_login`) | **Sem** credencial master hardcoded (§5). Login local novo: tabela de usuários (migration), hash forte no Rust (crate a adicionar — hoje nenhuma), sessão de usuário no backend, gate de rotas do módulo Agenda. Decisão sobre exigir login está em §6-D2 |
| CRUD clientes (`TClientes` Q1–Q4) | Vertical completa: domínio/port → service (validações de `02` §4.3) → adapter com SQL fixo bindado → commands nomeados → `commands.ts` → página consulta+cadastro reutilizando o seletor no agendamento |
| CRUD profissionais (`TProfissionais` Q5–Q7) | Idem; preservar maiúsculas/só-dígitos do contato **como validação/normalização declarada**, grade+form na mesma página (equivalente à tela única) |
| CRUD usuários (`TUsuarios` Q8–Q10) | Idem, com hash (nunca MD5) e **sem** exibir hash no form de edição (§5); `cd_permissao` só entra se D2 decidir papéis |
| Agendamento: consultar (Q12/Q13/Q14/Q16) | Domínio de agendamento no Rust com a regra de conflito (profissional+data+hora) **no backend** + constraint de unicidade no banco escolhido; grade de slots 08:00–17:45 gerada na Application (constantes preservadas — §6-D4), fundida com os lançamentos |
| Agendamento: novo (Q15 + wizard) | Fluxo em etapas no React: profissional → dia/hora (seletor com ocupados) → cliente (seletor reutilizado) → observação; campos derivados somente leitura; **sem acoplamento por globais** (estado explícito da página/store) |
| Relatórios (Q17–Q19 + FortesReport) | Commands read-only nomeados + telas de relatório com totais; visualização/impressão/PDF conforme D3 (§6) — hoje o destino não tem lib de PDF/impressão |
| Configuração do servidor (INI + XOR) | **Não portar o formato.** Configuração de conexão do módulo Agenda pelo mecanismo do destino (form transitório e/ou conexão salva DPAPI), generalizado ao banco escolhido (D1); nunca exibir a senha salva/atual |

## 4. O que precisa ser criado do zero (não existe no destino)

1. **Driver/config do banco do Agenda** — hoje `sqlx` só com `sqlite` e pool
   Oracle único (IPv4, porta 1521/`ORCL` fixos). D1 decide o alvo (§6).
2. **Autenticação local + papéis** (ver §3) — crate de hash, sessão, gate.
3. **Componentes de formulário** `input/select/textarea/label` (e máscaras de
   CPF/CNPJ/CEP/telefone/data se exigidas pelas regras de `02`) no padrão
   shadcn/base-nova + tokens; hoje só `<input>` nativo repetido.
4. **Domínio/calendário de agendamento** — hoje só o placeholder; sem lib de
   calendário, sem `date-fns`/fuso/recorrência (a origem também não tem —
   não inventar além do comprovado).
5. **Relatórios/PDF/impressão** — sem lib nos dois lados; variáveis em D3.
6. **Auditoria de negócio do Agenda** (exclusões de clientes/profissionais/
   usuários/agendamentos) — molde JSONL existente, arquivo/domínio próprios;
   incluir o ator (depende de D2).
7. **Testes/E2E do fluxo** login→cadastro→agendar→relatório (molde atual).

## 5. Comportamentos da origem que NÃO serão reproduzidos (defeitos/segurança)

Lista explícita para evitar "fidelidade" onde ela é defeito — cada item tem
evidência em `03` §8:

| Não portar | Motivo | Comportamento substituto no destino |
|---|---|---|
| Credencial master hardcoded idêntica usuário/senha (`unit_login`) | Backdoor; não seta `var_gbl_id_usuario` → FK quebrada | Login local com hash; nenhum usuário implícito |
| Senha do banco em texto claro no painel "Configuração Atual" e no INI com XOR | Vazamento de segredo | DPAPI (conexão salva) ou senha transitória em memória (`Zeroizing`); nunca exibir |
| Senha de usuário em MD5; hash exibido no form de edição | MD5 é rápido/invertível p/ senha; hash na UI vaza | Hash forte (argon2/bcrypt) no Rust; form de edição com campo de nova senha vazio (manter se vazio) |
| `MAX+1` concatenado como PK (Q20) | Colisão/vazamento sob concorrência | Auto-incremento/identity/sequence do banco escolhido (D1) |
| Estado vazado em singletons/globais (edição vira update do anterior) | Corrompe dados | Estado explícito por página/operação; "novo" sempre insere |
| Excluir/editar só por DELETE/duplo-clique (descoberta só no rodapé) | Usabilidade/acessibilidade | Ações visíveis em linha/menu com confirmação |
| Qualquer tecla no grid tenta selecionar/fechar | Defeito codificado | Seleção só por ação explícita |
| Comparação de datas de relatório como texto | Errada p/ formatos | Comparação de datas tipadas no Rust |
| `Result:=True` no `finally` da leitura do INI; `porta=` literal | Bugs latentes | Leitura de config com erro explícito (sem fallback silencioso) |
| Pasta `icones\*.png` externa sem proteção | Máquina nova quebra na 1ª mensagem | Ícones Lucide empacotados |
| Reabrir grade vazia após excluir agendamento (sem reconsulta) | UX | Recarregar a consulta após excluir |
| Acoplamento por globais entre forms (só funciona via `unit_agenda`) | Frágil | Passagem explícita de parâmetros/estado |
| Sem edição de agendamento | **Limitação funcional, não defeito de segurança** — fica como está? Ver D5 (§6) | Decisão em D5; sem decisão, reproduzir "só criar/excluir" |
| `cd_permissao` morta | Coluna sem uso | Só entra se D2 criar papéis de verdade |

## 6. Decisões fundacionais em aberto (bloqueiam a implementação)

Nenhuma está decidida nos fontes consultados. A **TASK-001** deve registrá-las
como ADR em `NewAgenda/` antes de qualquer código.

- **D1 — Banco alvo do módulo Agenda.** Opções:
  (a) **MySQL próprio** com o schema `agenda` (fiel ao runtime atual; exige
  feature/crate MySQL nova, ciclo de vida de conexão próprio coexistindo com o
  pool Oracle, e config host/porta/base — o form atual aceita só IPv4);
  (b) **Oracle** com as tabelas dos scripts `Oracle/Table1..4` (exige reescrever
  `concat()`→concatenação Oracle etc.; a origem **nunca** rodou em Oracle);
  (c) **SQLite local** em `app_local_data_dir` (simples p/ desktop single-machine;
  muda o modelo cliente-servidor/multiestação da origem e o backup atual
  `exp/imp` não cobre SQLite).
  Relacionado: **não** mapear clientes do Agenda para `CADASTROS` do ERP Oracle
  (`docs/cadastro-banco-dados.md`) sem decisão explícita — são modelos distintos
  (o do Agenda: cadastro enxuto c/ `nr_cpf`; o do ERP: PF/PJ unificado, 282
  colunas, com pendências de órfãos/schema registradas naquele documento).
- **D2 — Exigir login no módulo Agenda?** A origem tem login + tabela
  `usuarios` (mas permissão morta). O destino hoje não tem login nenhum.
  Opções: (a) portar login local com papéis reais (`cd_permissao` ganhando
  função, checagem no backend por command); (b) portar só o cadastro de
  usuários como dado operacional vinculado ao agendamento
  (`usu_id_usuarios`), sem gate; (c) não portar usuários — mas aí `agendamento.
  usu_id_usuarios NOT NULL` + FK exige redefinir a coluna. Em qualquer opção:
  sem master hardcoded, sem MD5.
- **D3 — Saída dos relatórios.** A origem usa `Preview` do FortesReport
  (visualizar/imprimir). Opções no destino: tela de relatório p/ leitura +
  imprimir via WebView; PDF gerado no Rust (crate nova); exportação CSV/XLSX;
  ou só tela (sem imprimir/PDF) na 1ª entrega. As consultas Q17–Q19 são
  independentes dessa escolha.
- **D4 — Horário comercial configurável?** A origem fixa 08:00–17:45 em slots
  de 15 min no código (`fnc_montar_agenda`), sem configuração. Preservar as
  constantes (fiel) ou tornar configurável (tabela/parâmetro novo)? Sem
  decisão, preservar constantes.
- **D5 — Editar agendamento existe?** A origem não tem UPDATE de agendamento
  (só criar/excluir). Reproduzir a limitação ou incluir edição? Não presumir
  inclusão — registrar a decisão; a TASK-012 cobre o fluxo comprovado.
- **D6 — Busca de CEP externa (ACBrCEP) entra?** Depende de rede/serviço
  externo em tempo de uso. Sem decisão, o campo CEP é só preenchimento manual
  com máscara — **não** inventar integração nova.

## 7. Mapeamento tela a tela (origem → destino)

| Tela Delphi (unit) | Destino previsto | Observação |
|---|---|---|
| `unit_principal` (Home) | Shell/sidebar existentes; Agenda vira rota filha/irmã conforme o desenho | Slot `agenda` já existe; ícones da origem viram itens com rótulo |
| `unit_login` | Página de login nova (se D2a) + gate no shell | Sem master; ver §3/§5 |
| `unit_agenda` (consulta) | `AgendaPage` preenchida: filtros (data/profissional/cliente) + `DataGrid`/grade de slots | Excluir exige ação visível + confirmação + auditoria |
| `unit_agendamento` (wizard) | Diálogo/página em etapas dentro do módulo Agenda | Estado explícito; sem globais |
| `unit_agendamento_consulta` (horário) | Passo/diálogo do wizard com ocupados do profissional | Regra de conflito também no backend |
| `unit_cliente_consulta` | Página de clientes + modo seletor reutilizável | Duplo-clique/DELETE viram ações explícitas |
| `unit_cliente_cadastro` | Formulário de cliente (mesma página ou diálogo/modal) | Tipo de pessoa = só UI/máscara (não persistir — `02` §4.2); CEP externo só se D6 |
| `unit_profissionais` | Página profissionais (form+lista) | Molde "tela única" preservado conceitualmente |
| `unit_usuario_consulta/_cadastro` | Páginas de usuários (se D2) | Sem exibir hash; sem MD5 |
| `unit_relatorios` + 3 relatórios | Hub + telas de relatório (D3 p/ imprimir/PDF) | Sem captura de origem — DFM é a referência |
| `unit_configurarServidor` | Config. de conexão do módulo (D1) — **conceito**, não layout | Nunca mostrar senha atual |
| `unit_mensagens` | Toast + `ConfirmDialog` (molde existente) | Sem pasta `icones\` |

## 8. Lacunas que permanecem (registradas, não presumidas)

1. D1–D6 (§6) — decisões do usuário/produto, não deriváveis dos fontes.
2. Versão exata do Delphi (só indícios — `00` §1) e intenção dos scripts Oracle.
3. Layout de login/relatórios sem capturas (só `.dfm`).
4. Comportamento real com múltiplas estações concorrentes no MySQL da origem
   (o código não trata — `MAX+1` colide); o desenho do destino deve decidir
   concorrência pela constraint do banco escolhido, não copiar a ausência.
5. Dados reais de produção além dos dumps de teste de 2025-05-07 — o destino
   não deve assumir que os dumps são a base de produção.
