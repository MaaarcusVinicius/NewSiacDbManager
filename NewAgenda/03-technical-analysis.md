# 03 — Análise técnica (implementação original)

> **Base:** `C:\SiacDBManager\Agenda\fontes\` (26 `.pas`, 17 `.dfm`) e
> `Script Banco de dados\`. Referências no formato `arquivo:procedimento (linhas)`.
> Credenciais literais omitidas.
> **Estado:** concluído em 2026-12-09.

## 1. Arquitetura original em uma frase

Telas VCL + classes de domínio com SQL embutido + DataModule mínimo (sem
datasets) + utilitários globais (`unit_funcoes`). Não há camada de serviço,
transações, testes ou controle de concorrência.

## 2. Modelo de dados

Schema MySQL `agenda` (InnoDB, `utf8`) —
`Script Banco de dados/MySQL/Sql Criação Banco.txt`:

- **`clientes`** (l.20-37): `id_cliente INT PK`, `ds_cliente VARCHAR(100)`,
  `dt_nascimento DATE`, `nr_cpf VARCHAR(50)`, `nr_rg VARCHAR(45)`,
  `nr_cep VARCHAR(8)`, `ds_endereco VARCHAR(100)`, `nr_numero VARCHAR(10)`,
  `ds_complemento VARCHAR(45)`, `ds_bairro VARCHAR(60)`,
  `ds_cidade VARCHAR(70)`, `ds_uf CHAR(2)`, `nr_telefone VARCHAR(20)`,
  `nr_telefone2 VARCHAR(20)`, `ds_obs VARCHAR(255)`. Demais campos NULL.
- **`profissionais`** (l.43-49): `id_profissional INT PK`,
  `ds_profissional VARCHAR(100)`, `ds_especialidade VARCHAR(45)`,
  `nr_contato VARCHAR(12)`.
- **`usuarios`** (l.55-64): `id_usuarios INT PK`, `ds_usuario VARCHAR(45)`,
  `ds_login VARCHAR(45)`, `ds_senha VARCHAR(10)` na criação — **incompatível**
  com o MD5 de 32 caracteres gravado pelo código; o dump de 2025 já está com
  `varchar(255)`. `cd_permissao TINYINT NULL` via `ALTER TABLE` posterior
  (l.64) — coluna operacionalmente morta (§8, `02` §6).
- **`agendamento`** (l.69-96): `id_agendamento INT PK`,
  `cli_id_cliente/pro_id_profissional/usu_id_usuarios INT NOT NULL`,
  `dt_data DATE NULL`, `hr_hora CHAR(5) NULL`, `ds_obs VARCHAR(255) NULL`;
  3 FKs (`fk_agendamento_clientes`, `fk_agendamento_profissionais1`,
  `fk_agendamento_usuarios1`) com `ON DELETE/UPDATE NO ACTION` + índices sobre
  as FKs.

Divergências entre fontes: `nr_cep` 8 (script) × 50 (dump/Oracle);
`nr_telefone2` 20 (script) × 50 (dump/Oracle); `ds_senha` 10 × 255;
`cd_permissao` TINYINT (MySQL) × `CHAR(4)` (Oracle). Ver `00-inventory.md` §5.

**Versões Oracle** (`Script Banco de dados/Oracle/Table1..4`): mesmas tabelas em
sintaxe Oracle (`NUMBER(11)`, `VARCHAR2`, FKs de `agendamento` sem ação
explícita, índices `idx_agendamento_cli/pro/usu`). **Não usadas pelo runtime**:
driver fixo MySQL e SQL com `concat()`/`UPPER(concat(...))` (incompatível com
Oracle). Intenção não esclarecida (lacuna).

**Dumps** `MySQL/Dump20250507/` (2025-05-07, dados de teste): tabelas já com
tipos ampliados; senhas de usuário em hex MD5; ~22 agendamentos em 2025-04/05.

## 3. Conexão e DataModule

### 3.1 `classe.conexao.pas` — `Tconexao` (l.9-142)

Classe sobre um `TFDConnection` injetado (`Create(NomeConexao)`, l.47-50).
Propriedades: `Servidor`, `Base`, `Login`, `Senha`, `Porta`, `MsgErro`.

- `fnc_conectar_banco_dados` (l.58-88): limpa params → lê o INI; sem INI,
  `MsgErro='O arquivo de configuração não foi encontrado!'` e retorna falso.
  Monta `Server=`, `user_name=`, `password=`, `porta=` (nome literal `porta`,
  grafia do código), `Database=`, `DriverID=MySQL` (fixo, l.74);
  `except → MsgErro:=E.Message`.
- INI ao lado do exe (`ChangeFileExt(Application.ExeName,'.ini')` → `Agenda.ini`):
  `[Configuracao] Servidor/Base/Porta`, `[Acesso] Login/Senha`
  (l.102-106, leitura l.129-133). Senha ofuscada com XOR simétrico
  (`unit_funcoes.Criptografia`, chave literal embutida — omitida). **Nenhum
  valor hardcoded na classe** — defaults residem no `.dfm` do DataModule e nos
  `Text` da tela de configuração.
- `fnc_ler_ArquivoIni` (l.114-140): `Result:=True` está no `finally` — qualquer
  exceção dentro do `try` ainda produz `True` ao sair (bug latente registrado).
- Destrutor desconecta (l.52-56).

### 3.2 `unit_dados.pas/.dfm` — `Tform_dados` (DataModule)

DFM mínimo (26 linhas) com 3 componentes — **sem datasets/providers/queries
persistentes**; todo acesso é por `TFDQuery` criado em runtime pelas classes:

- `FDConnection` com params default embutidos no DFM (valores omitidos;
  descartados na prática porque `fnc_conectar_banco_dados` faz `Params.Clear`);
- `MySQLDriverLink` com `VendorLib` absoluto (instalação MySQL Server 5.7 local;
  `libmysql.dll` em `fontes/` não é referenciado por essa propriedade);
- `FDGUIxWaitCursor1`.

`DataModuleCreate` (l.41-47) instancia `Conexao` e `Usuarios` como
**singletons de aplicação** (campos públicos). `GetProfissional()` (l.59-69) é
factory lazy de instância única de `TProfissionais` para toda a vida do app —
o estado (`Id_Profissional`) persiste entre telas (§8).

Padrão global: **toda operação abre/fecha a conexão** e cada classe mantém uma
`TFDQuery` de consulta — em `clientes/profissionais/agendamento` é **variável
unit-level global compartilhada** (`QryConsulta`), problema de reentrância;
em `usuarios` é campo de instância; em `relatorios`, 3 campos.

## 4. Inventário completo de SQL (Q1–Q20)

Todas parametrizadas por nome (`:param`), exceto Q20 (concatenação) e os
DELETEs via `ExecSQL(sql, [id])`. **Não há transações** (nenhuma ocorrência de
`StartTransaction/Commit/Rollback` no projeto). Joins por vírgula (equijoin
implícito) em Q12/Q13/Q17–Q19. **Não existe UPDATE de agendamento.**

| # | Arquivo:procedimento | Tipo | Resumo |
|---|---|---|---|
| Q1 | `classe.clientes.fnc_cosnulta` (79-114) | SELECT | `clientes` todas as colunas `WHERE ds_cliente LIKE :p_texto OR ds_endereco LIKE :p_texto` |
| Q2 | `classe.clientes.fnc_inserir_alterar` INSERIR (133-168) | INSERT | 15 colunas de `clientes`; id = `fnc_proximo_codigo` |
| Q3 | idem ALTERAR (170-192) | UPDATE | mesmas colunas `WHERE id_cliente=:p_id_cliente` |
| Q4 | `classe.clientes.prc_deleta` (228-246) | DELETE | por `id_cliente`, após confirmação |
| Q5 | `classe.profissionais.fnc_consulta` (56-77) | SELECT | `profissionais` + `UPPER(concat(...)) AS ds_profissional2`, `WHERE ds_profissional LIKE :p_texto` |
| Q6 | `classe.profissionais.fnc_inserir_alterar` (95-115) | INSERT/UPDATE | `profissionais(...)`; id por `MAX+1` |
| Q7 | `classe.profissionais.prc_deleta` (140-158) | DELETE | por `id_profissional`, confirmação + reconsulta |
| Q8 | `classe.usuarios.fnc_operacoes_crud` CONSULTAR (72-86) | SELECT | `usuarios(...) WHERE ds_usuario LIKE :p_ds_usuario` |
| Q9 | idem EXCLUIR (88-89) | DELETE | por `id_usuarios` (`StrToInt`) |
| Q10 | idem INSERIR/ALTERAR (100-130) | INSERT/UPDATE | `usuarios(...)`; id por `MAX+1` |
| Q11 | `classe.usuarios.fnc_valida_login` (157-220) | SELECT | `WHERE ds_login=:p_ds_login`; senha conferida em memória |
| Q12 | `classe.agendamento.fnc_consulta` (68-106) | SELECT join | agendamento+cliente+profissional `WHERE pro=:p_id_profissional AND dt_data=:p_data ORDER BY hr_hora` |
| Q13 | `classe.agendamento.fnc_consulta_por_cliente` (108-143) | SELECT join | idem `WHERE C.DS_CLIENTE LIKE :p_nome_cliente ORDER BY C.DS_CLIENTE` |
| Q14 | `classe.agendamento.fnc_validar_agendamento` (145-182) | SELECT | mesmo profissional+data+hora; retorna `IsEmpty` |
| Q15 | `classe.agendamento.fnc_inserir` (184-242) | INSERT | `agendamento(...)`; id por `MAX+1`; `usu_id_usuarios := var_gbl_id_usuario` |
| Q16 | `classe.agendamento.prc_deleta_agendamento` (274-289) | DELETE | por `id_agendamento`, confirmação |
| Q17 | `classe.relatorios.prc_agendamento_periodo` (98-129) | SELECT join 4 tab. | + `USUARIOS.DS_USUARIO`; `DT_DATA BETWEEN :Inicio AND :Fim ORDER BY data, hora` |
| Q18 | `classe.relatorios.prc_agendamento_cliente` (61-96) | SELECT join 4 tab. | Q17 + `CLI_ID_CLIENTE=:p_id_cliente` |
| Q19 | `classe.relatorios.prc_agendamento_proifissional` [sic] (131-167) | SELECT join 4 tab. | Q17 + `PRO_ID_PROFISSIONAL=:p_codigo_profissional` |
| Q20 | `unit_funcoes.fnc_proximo_codigo` (202-229) | SELECT | `SELECT MAX(<Campo>) FROM <Tabela>` — **concatenação literal**; usado por Q2/Q6/Q10/Q15 |

## 5. Classes de domínio

Padrão comum: propriedades espelham colunas; construtor recebe `TFDConnection`;
validações moram nas telas/`unit_funcoes`, não nas classes.

- **`TClientes`** (`classe.clientes.pas`, 248 linhas): 15 propriedades 1:1 com
  a tabela; `fnc_cosnulta` (Q1), `fnc_inserir_alterar(Tipo; out Erro)` (Q2/Q3 —
  qualquer valor ≠ `'INSERIR'` cai no UPDATE; `except → Erro:=E.Message`),
  `prc_deleta` (Q4, confirmação Sim/Não, sem try/except).
- **`TProfissionais`** (`classe.profissionais.pas`, 160 linhas):
  `fnc_consulta` (Q5), `fnc_inserir_alterar` (Q6; após sucesso reconsulta),
  `prc_deleta` (Q7).
- **`TAgendamento`** (`classe.agendamento.pas`, 291 linhas): campos do
  agendamento; `fnc_validar_agendamento` (Q14 — regra central, ver `02` §7.1),
  `fnc_consulta`/`fnc_consulta_por_cliente` (Q12/Q13),
  `fnc_inserir: string` (Q15 — `''`=sucesso, senão `E.Message`; usa o global de
  sessão, não a propriedade `usu_id_usuarios`),
  `fnc_montar_agenda` (slots 08:00–17:45 de 15 em 15 min, l.244-272 — horário
  comercial hardcoded, sem configuração), `prc_deleta_agendamento` (Q16).
  **Sem método de alteração.**
- **`TUsuarios`** (`classe.usuarios.pas`, 222 linhas):
  `fnc_operacoes_crud(Tipo, parametro; out Erro)` despacha CONSULTAR/EXCLUIR/
  INSERIR/ALTERAR (tipo desconhecido → SQL vazio → exceção capturada em `Erro`);
  `fnc_valida_login` (Q11; mensagens distintas usuário inexistente/senha
  inválida; sem `except`).
- **`TRelatorios`** (`classe.relatorios.pas`, 169 linhas): sem campos de
  domínio; 3 queries (Q17–Q19), sem tratamento de exceção.
- **`Tconexao`**: ver §3.1.
- **Utilitários `unit_funcoes.pas`** (243 linhas): globais de sessão
  (`var_gbl_nome_usuario`, `var_gbl_id_usuario`); `Criptografia` (XOR);
  `fnc_criar_menssagem` (todas as mensagens/confirmações); 
  `prcValidarCamposObrigatorios` (regra Tag=5+Hint — `02` §10.1);
  `TrocaCaracterEspecial` (38 acentuados + remoção de 48 símbolos; literais
  parcialmente corrompidos por encoding ANSI); `fnc_sonumeros` (só dígitos);
  `fnc_proximo_codigo` (Q20; `Destroy` da query **comentado** — vazamento);
  `MD5` (Indy, hex).
- **`uLoggerSingleton`** (89 linhas): singleton para `Log.txt` ao lado do exe —
  **zero chamadores** (grep confirma uso só dentro da própria unit). Morto.

## 6. Telas (forms) — fluxo e acoplamentos

Padrão visual: `TPanel` (`pnl_fundo`), `TSpeedButton` sobre painéis com glifos
embutidos, `TImage` com logos no DFM, Segoe UI azul/cinza. **Sem `TMainMenu`** —
navegação por botões na principal. Criação/liberação manual em
`try/finally ... Free/Destroy` (inconsistente entre telas).

| Form | Papel | Handlers/fluxo principais | Acoplamentos |
|---|---|---|---|
| `unit_login` | Login (master hardcoded **ou** `fnc_valida_login` com MD5) | `spb_confirmaLoginClick` l.74-85; Enter confirma; ESC/`X` → `Terminate` | Globais de sessão; master não seta `var_gbl_id_usuario` |
| `unit_principal` | Home por ícones (sem permissão por perfil) | Cada botão abre o form modal correspondente (l.67-143) | Esconde `pnl_fundo` durante config. do servidor |
| `unit_mensagens` | Modal genérico Sim/Não/OK | `FormShow` (ícone via `LoadFromFile` **sem proteção**); Enter=Sim, ESC=Não; `caFree` no fechar | Único mecanismo de feedback do sistema |
| `unit_configurarServidor` | Config. de servidor (2 painéis; senha atual em claro) | `btn_confirmaClick` l.84-123: valida → INI → testa → sucesso termina o app (reinício) | Escreve via `form_dados.Conexao` |
| `unit_agenda` | Consulta de agendamentos + grade de slots | `btn_consultaProfissionaisClick` l.62-135 (Q12 + `fnc_montar_agenda` fundida por `Locate`); por cliente Q13; DEL exclui e **não reconsulta** | Instância própria de `TAgendamento`; `qryHorarios.Free` comentado |
| `unit_agendamento` | Novo agendamento (wizard 1-2-3) | `btn_confirmaClick` l.73-129 (valida-generico → Q14 → Q15 no objeto de `form_agenda`); `btn_diaHorarioClick` l.131-165 | Grava no objeto de **`form_agenda`**; cliente setado pela consulta; `FormClose` comentado; campo `Profissional` morto |
| `unit_agendamento_consulta` | Seletor de dia/hora | Listagem de ocupados Q12; `btn_confirmaClick` l.50-102 devolve ao cadastro | Lookup usa DataSource de `form_agendamento` (DFM l.86); consulta via `form_agenda.Agendamento` |
| `unit_cliente_cadastro` | Cadastro de clientes (ACBr) | Validações `OnExit` (CPF/CNPJ, CEP externo, nascimento); grava via instância `Clientes` da consulta (l.128-185) | Máscaras por tipo de pessoa; `StrToDate` sem proteção na gravação |
| `unit_cliente_consulta` | Consulta **e** seletor de cliente | Q1; duplo-clique edita; DEL exclui; `btn_selecionaClick` devolve cliente/telefones ou id (l.88-116) | `KeyDown` chama selecionar p/ **qualquer tecla**; estado `id_cliente` vazado |
| `unit_profissionais` | Cadastro+lista (tela única) | Q5/Q6/Q7 via singleton; maiúsculas + só dígitos no contato | Estado `Id_Profissional` nunca resetado |
| `unit_usuario_consulta` + `unit_usuario_cadastro` | Consulta/cadastro de usuários | Q8–Q10; senha com hash viajando p/ o form de edição; confirmação de exclusão | Singleton `Usuarios`; `cd_permissao` comentada/morta |
| `unit_relatorios` + 3× `TRLReport` | Hub + relatórios Fortes (sem handlers) | `btn_confirmaClick` l.72-189 → Q17/Q18/Q19 → `Preview` + total | Comparação de datas como **texto** (l.105); sem validar seleção cliente/profissional |
| `unit_dados` | DataModule (ver §3.2) | `Create/Destroy`, `GetProfissional` lazy | Singletons globais |

## 7. Dependências externas

- **VCL/RTL:** Forms/StdCtrls/ExtCtrls/Buttons/Grids/DBGrids/DBCtrls/Mask/
  Dialogs, `WinXCalendars` (`TCalendarPicker`), `pngimage`, `Datasnap.DBClient`.
- **FireDAC:** `TFDConnection` único + `TFDPhysMySQLDriverLink` + `libmysql.dll`.
- **Indy:** `TIdHashMessageDigest5` (MD5).
- **ACBr:** `ACBrCEP` (busca de CEP via **rede/serviço externo** no `OnExit` do
  CEP), `ACBrValidador` (CPF/CNPJ), `ACBrEnterTab` (Enter pula campo),
  infra `ACBrSocket/ACBrBase/ACBrAAC`.
- **FortesReport:** `TRLReport` nos 3 relatórios atuais, com `Preview`.
- **FastReport:** pacotes/componentes no ambiente (`frx29*`, `frxSVGGraphic` em
  `unit_login.pas:8`), mas **nenhum `TfrxReport` no código atual** — só no
  experimento `__recovery`.
- **Não usados** (pacotes do `.dproj` l.76): DevArt `dac290/odac290`, `siacPack`,
  `spd*`, `SynEditDR`, `VirtualTreesR`, TeeChart etc.

## 8. Erros, defeitos codificados e lacunas técnicas

Somente o que o código evidencia (não são regras a portar — ver `04` §5):

1. **Pasta `icones\` ausente** — `LoadFromFile` sem proteção no form de
   mensagens; em máquina nova a primeira mensagem tende a lançar exceção.
2. **`VendorLib` absoluto** (MySQL Server 5.7 local) × `libmysql.dll` local não
   referenciado.
3. **Master sem usuário**: login master não seta `var_gbl_id_usuario` →
   agendamento com `usu_id_usuarios=0` (violação de FK provável em Q15).
4. **`cd_permissao` morta**: coluna/classe/queries existem; combo invisível e
   sem fonte; atribuição comentada; nenhuma tela/menu condicionado a ela.
5. **Estado vazado por singletons/globais**: `Id_Profissional`
   (`GetProfissional`), `id_usuarios` (`Usuarios`), `id_cliente`
   (`Clientes` da consulta) nunca zerados — "novo" na mesma sessão pode virar
   UPDATE do registro anterior. `QryConsulta` global por unit compartilhada.
6. **`MAX+1` como PK** (Q20): concatenado, sem transação/sequência, com
   vazamento e reconexão forçada; colisão sob concorrência.
7. **Sem edição de agendamento**; após excluir/novo, a grade fica em branco ou
   desatualizada até nova consulta manual.
8. **Acoplamentos por globais entre forms** (`form_agenda.Agendamento`,
   DataSource emprestado no DFM, checagens `form_x <> nil` frágeis):
   `unit_agendamento` só funciona aberta de `unit_agenda`.
9. **`dbgrd_consultaClientesKeyDown`** chama selecionar para qualquer tecla.
10. **Relatórios**: datas comparadas como texto; modos cliente/profissional sem
    validar seleção (id 0 / `KeyValue` nula como `Integer`).
11. **Senha na edição**: o hash MD5 é exibido no campo de senha; a preservação
    depende de comparar com `UpperCase(senha_original)`.
12. **`__history` divergente** (377 arquivos; versões recentes não batem com os
    atuais) e **`__recovery`** (experimento FastReport abandonado, 2026-03-25).
13. **Scripts Oracle × runtime MySQL**: DDLs Oracle sem driver correspondente;
    SQL usa `concat()` (MySQL). Intenção não esclarecida.
14. **INI**: parâmetro `porta=` literal; `Result:=True` no `finally` da leitura.
15. **Consultas/deletes/`fnc_valida_login` sem `except`** (propagam ao handler
    padrão do Delphi); reconexão forçada (`Connected:=False/True`) em toda
    operação, sem retry/timeout/log efetivo.
16. **Escritas** retornam `Boolean+out Erro` ou a string de erro com a
    **mensagem original da exceção** exibida ao usuário (`02` §10.4) — este é o
    único padrão de erro a preservar conceitualmente (ver `04`).
17. Sem testes versionados; sem controle de versão visível na pasta; deploy
    implícito = exe + INI + dll + pasta `icones\` não versionada.

## 9. Arquivos mortos/não referenciados

- `fontes/Old_unit_dados.pas` — fora do `.dpr`/`.dproj`; mesmo nome de unit do
  atual (colisão se recolocado).
- `uLoggerSingleton.pas` — no projeto, zero chamadores.
- Mortos em uso: `TAgendamento.usu_id_usuarios` (escrita usa o global),
  `Tform_agendamento.Profissional`, `dbl_cmb_grupoUsuario` (invisível/sem
  fonte), `uses unit_principal` em `classe.usuarios` (sem uso), bloco FireDAC
  em `unit_mensagens`, `QryConsulta` abandonada em `unit_agenda`.
- Resíduos: `unit_agendamento.vlb`, `Agenda.identcache`, `Agenda.dproj.local`,
  ícones `Agenda_Icon/1/3.ico` (só `Icon2` é efetivo), `Win32/Debug/*`,
  `OutPut/DCU/frx*.dcu`/`fs_*.dcu`, dumps de teste de 2025-05-07.
- Nenhum form `.pas/.dfm` está fora do `.dpr` (os 3 relatórios só são
  instanciados pelo hub).
