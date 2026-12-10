# ADR — Decisões fundacionais do módulo Agenda (D1–D6)

> **Data:** 2026-12-09 (decisões do usuário nesta sessão)
> **Origem das alternativas:** `04-architecture-mapping.md` §6.
> **Efeito:** este ADR **supera** as alternativas em aberto de `04` §6 para
> D1–D4. Onde `04` §§3–4 descrevem MySQL/login/relatórios como possibilidades,
> valem as decisões abaixo. A análise da origem (`00`–`03`) permanece fiel e
> não foi alterada.
> **Entrega desta fase:** somente documentação. Nenhum código foi alterado.

## D1 — Banco de dados: SQLite local ✅ Decidido

**Decisão:** criar e salvar **todos os dados do módulo Agenda no SQLite local**
(em `app_local_data_dir`, via SQLx — mesmo mecanismo das tabelas técnicas).

Consequências:

- Sem driver MySQL/Oracle novo, sem servidor de banco, sem configuração de
  host/porta/base para o Agenda. **A TASK-014 (configuração de conexão) está
  cancelada** — não há conexão externa a configurar; o diagnóstico do SQLite
  já existe na página Diagnóstico técnico.
- Schema por **migration versionada nova** (a atual tem 2 migrations; a do
  Agenda será a 3+): ver TASK-002 revisada.
- PKs geradas pelo banco (`INTEGER PRIMARY KEY AUTOINCREMENT` ou equivalente) —
  nunca o `MAX+1` da origem.
- Backup: o backup/restore atual do app é Oracle (`exp/imp`) e **não cobre**
  este SQLite. Cópia/segurança do arquivo local fica fora desta entrega, salvo
  decisão futura (registrar como risco conhecido, não inventar fluxo agora).

## D2 — Autenticação: sem tela de login ✅ Decidido (com D2.1)

**Decisão:** **não** haverá tela de login de usuário no módulo Agenda.

Consequências:

- A tabela `usuarios` da origem **não será portada** como cadastro de login;
  não há MD5, não há credencial master, não há `cd_permissao`/papéis.
- A coluna `agendamento.usu_id_usuarios` (FK p/ `usuarios`) **sai do schema**:
  sem login, não há usuário de sessão a vincular. (A especialidade de
  "Agendado por" dos relatórios da origem perde o sentido — coerente com D3.)
- Não confundir com a sessão **Oracle** do app (inalterada) nem com as
  **conexões salvas DPAPI** (inalteradas).

### D2.1 — Senha para acessar o menu Agenda ✅ Decidido (recurso a criar)

**Decisão:** criar um recurso onde o usuário poderá **criar uma senha para
acessar o menu Agenda**.

Desenho registrado (a confirmar nos detalhes marcados ⚠️):

- Uma **senha única do módulo** ("senha da Agenda"), definida pelo próprio
  usuário, exigida ao entrar no menu Agenda. Sem senha definida, o acesso é
  livre (estado inicial) — ⚠️ confirmar: *primeiro acesso sem senha já abre
  direto e oferece criar a senha?*
- A senha é gravada **somente como hash** (argon2/bcrypt no Rust — crate nova
  em `src-tauri/Cargo.toml`) numa tabela de configuração local criada pela
  migration da TASK-002. Nunca texto claro, nunca sai ao React.
- Verificação (`verify`) é command Rust nomeado; o frontend só recebe
  `definida: boolean` + resultado da tentativa. Após desbloquear, a sessão do
  módulo fica em memória no backend (não persistir desbloqueio em disco).
- ⚠️ Confirmar: **alterar/remover a senha** exige a senha atual? (Desenho
  proposto: sim p/ alterar; remover = "desativar senha" exigindo a atual.)
- **Recuperação por e-mail (2026-12-09, decisão do usuário — supersede o
  desenho sem-recuperação acima):** ao definir/alterar a senha, o **e-mail de
  recuperação é obrigatório**; a senha fica gravada como hash argon2 (verificação)
  **+ cópia reversível cifrada com DPAPI** (só o perfil Windows atual lê),
  descriptografada apenas no backend para montar os e-mails. Ao
  definir/alterar, o app envia um e-mail de confirmação **com a senha** ao
  e-mail informado; na tela de bloqueio, **“Esqueci minha senha”** reenvia a
  senha cadastrada ao mesmo e-mail. Envio via **SMTP KingHost :587 STARTTLS**
  (mesmo servidor do legado, `Classe.EmailLogs.pas`): configuração **fixa no
  código** (`smtp.kinghost.net:587`, `cliente@siacsistemas.com.br` e a senha
  da conta, como em `ConfigurarParametrosPadrao` do legado) por decisão
  explícita do usuário — o operador não edita o servidor de e-mail e não há
  tela de configuração SMTP. Risco aceito registrado: a credencial fica
  extraível do binário/fonte (mesma exposição do legado, achado SEG-001);
  rotacioná-la no provedor exige nova versão do app. Templates HTML/texto com wordmark SIAC SISTEMAS, instruções
  claras e rodapé “© ano SIAC Sistemas — Todos os direitos reservados”.
  **Design System de E-mails (2026-12-09, decisão do usuário):** o visual dos
  e-mails foi modernizado e formalizado em `docs/email-design-system.md`
  (tokens derivados da paleta SIAC, cartão 600 px, componentes reutilizáveis
  `html_shell`/`password_box`/`steps_block`/`notice_block` em
  `agenda_email.rs`, HTML único com estilos inline) como padrão para todos
  os e-mails transacionais futuros.
- ⚠️ Confirmar: tentativas/ilimitado vs. bloqueio temporário após N erros?
  (Proposto mínimo: sem bloqueio nesta entrega, com auditoria local das
  tentativas falhas — gravar ou não gravar fica na TASK-009.)

Tasks afetadas: **TASK-009** (credencial: comandos definir/verificar/alterar/
remover + hash) e **TASK-010** (gate: tela de desbloqueio ao abrir o menu
Agenda + sessão em memória no backend). O login de usuário da origem e o CRUD
de usuários **saem do escopo**.

## D3 — Relatórios: fora desta entrega ✅ Decidido

**Decisão:** **não criar ainda** a parte de relatórios.

Consequências:

- **TASK-013 adiada** (não executada nesta entrega; permanece documentada
  como backlog, com consultas Q17–Q19 registradas em `03`).
- Nada de PDF/impressão/FortesReport nesta entrega; nenhuma crate nova por isso.
- O menu Agenda não terá item "Relatórios" até nova decisão.

## D4 — Horários: livres, compromissos profissionais e pessoais juntos ✅ Decidido

**Decisão:** horário **livre** (sem a grade fixa 08:00–17:45 da origem); a
pessoa poderá criar **compromissos profissionais e pessoais junto** (na mesma
agenda/calendário).

Isto **supera** duas restrições da origem (ver `02` §7): os slots fixos de
15 min e o modelo em que todo agendamento exige cliente **e** profissional.

Consequências de modelagem (detalhe nas TASK-002/003/011/012 revisadas):

- Novo campo de **tipo** no compromisso: `profissional` | `pessoal`.
  - `profissional`: cliente e profissional **opcionais ou obrigatórios?** ⚠️
    Confirmar (proposto: profissional obrigatório; cliente opcional).
  - `pessoal`: sem cliente/profissional; precisa de um **título/descrição
    curta** própria ⚠️ (proposto: campo `titulo` obrigatório), reusando
    `ds_obs` como observação.
- Horário livre ⇒ `dt_data DATE + hr_hora CHAR(5)` da origem não serve:
  proposto **`inicio`/`fim` em DATETIME** (fim ≥ início; duração livre) ⚠️
  confirmar se "fim" é obrigatório ou se vale só início (origem só tinha início).
- Conflito: a regra da origem (mesmo profissional+data+hora) é substituída por
  ⚠️ **sobreposição de intervalos**:
  - profissional: mesmo profissional com intervalos sobrepostos → bloquear
    (proposto) ou só avisar?
  - pessoal: sobreposição com qualquer compromisso é permitida ("junto" =
    mesma agenda, podendo coexistir) ou também bloqueia?
  Sem confirmação, a TASK-003 implementará: **bloqueia sobreposição do mesmo
  profissional; pessoal não bloqueia nem é bloqueado** — e o ADR registra que
  essa é a leitura adotada de "livre/junto", revisável.
- A constraint de unicidade exata da TASK-002 original **não se aplica** a
  intervalos: SQLite não tem constraint de sobreposição; a checagem é no
  service (TASK-003) com consulta de sobreposição (TASK-004), assumindo
  uso single-machine (sem concorrência multiestação neste desenho).
- **Alerta de concorrência (2026-12-09, pedido do usuário):** sobreposições
  que não são do mesmo profissional (ex.: pessoal × profissional, como na
  captura enviada) geram **alerta sutil** na lista (uma linha discreta sob o
  nome: “concorrente · 12:15–13:09”, com os parceiros no tooltip) e no
  formulário de criação (texto de aviso com o compromisso conflitante e o
  intervalo do choque, botão “Criar mesmo assim”) — ou seja, **avisa, mas
  permite** confirmar. A sobreposição do **mesmo profissional** continua
  bloqueada (regra do service + botão desabilitado no formulário).

## D5 — Editar agendamento: decidido no piloto automático (2026-12-09) ✅

**Decisão (piloto automático, sem interação):** implementar edição de
compromisso. A origem não tinha UPDATE, mas a ausência era limitação, não
regra de negócio; o diálogo já compartilhava validações com a criação.

Implementação: botão "Editar compromisso" por linha abre o mesmo diálogo
pré-preenchido; command nomeado `update_agenda_appointment` reusa as
validações da criação (`normalize_appointment`) com o próprio registro
excluído da contagem de sobreposição, auditoria prévia `update_appointment`
em `agenda-audit.jsonl` e `NotFound` para registro inexistente. O registro
original deste ADR ("Deixei pendente", só criar/excluir) fica superseded
por esta decisão; o texto histórico permanece em `02`/`03`/`04`.

## D6 — Busca externa de CEP: não respondido ⏳

O usuário não se manifestou sobre D6. Até nova decisão: campo CEP **manual,
com máscara, sem ACBrCEP/nenhuma integração externa** (a validação de
existência da origem dependia de rede/serviço externo — não reproduzir).

## Resumo das tasks após o ADR

| Task | Efeito |
|---|---|
| TASK-001 | **Concluída** por este ADR (D1–D4 decididos; D5/D6 registrados como pendentes com tratamento explícito) |
| TASK-002 | Revisada: SQLite local, sem tabela `usuarios`, com tipo/título/início-fim do compromisso, tabela da senha do módulo |
| TASK-003 | Revisada: domínio de horário livre + tipos profissional/pessoal + sobreposição |
| TASK-004 | Revisada: adapter SQLx/SQLite (pool local), sem driver externo |
| TASK-005 | Revisada: IPC + commands da senha do módulo; sem login de usuário |
| TASK-006 | Sem mudança |
| TASK-007 / TASK-008 | Sem mudança de escopo (clientes/profissionais inalterados) |
| TASK-009 | **Reescrita:** credencial/senha do módulo Agenda (era CRUD de usuários) |
| TASK-010 | **Reescrita:** gate de acesso ao menu Agenda (era login/sessão de usuário) |
| TASK-011 | Revisada: consulta unificada (profissional+pessoal), sem grade fixa de slots |
| TASK-012 | Revisada: criar compromisso livre (profissional ou pessoal) |
| TASK-013 | **Adiada** (D3) — backlog, fora desta entrega |
| TASK-014 | **Cancelada** (D1=SQLite local; sem conexão externa) |
| TASK-015 | Revisada: E2E com gate de senha; sem etapa de relatórios/conexão |

> Subquestões ⚠️ acima são detalhes de desenho a fechar **dentro** das tasks
> indicadas (com registro no código/testes), não novas decisões bloqueantes —
> exceto se o usuário quiser ajustá-las agora.
