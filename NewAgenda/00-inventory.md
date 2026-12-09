# 00 — Inventário e reconhecimento

> **Projeto de origem:** `C:\MyProjeto\Agenda` (referência, somente leitura nesta fase)
> **Projeto de destino:** `C:\MyProjeto\SiacDBManager\NewSiacDbManager`
> **Método:** leitura dos fontes em `Agenda\fontes\`, scripts em
> `Agenda\Script Banco de dados\` e artefatos em `OutPut\`. Toda afirmação indica o
> arquivo que a comprova. Valores de credenciais literais são **omitidos**
> (indica-se apenas "hardcoded"/"configurável"/"presente").
> **Estado:** concluído em 2026-12-09.

## 1. Identidade do projeto

| Item | Valor | Evidência |
|---|---|---|
| Nome do programa | `Agenda` ("SIAC AGENDAMENTO" na tela principal) | `fontes/Agenda.dpr:1`; `unit_principal.dfm` |
| Tipo | Aplicação desktop Windows **VCL** (Delphi/Object Pascal) | `fontes/Agenda.dproj:5` (`FrameworkType=VCL`) |
| Banco em runtime | **MySQL via FireDAC** (`DriverID=MySQL`, fixo) | `fontes/classe.conexao.pas` (`Tconexao.fnc_conectar_banco_dados`); `fontes/unit_dados.dfm:7` |
| Versão do Delphi | Não declarada de forma inequívoca. `<ProjectVersion>20.1</ProjectVersion>` e personalidade `Delphi.Personality.12`, pacotes sufixo `29/290` — conjunto típico de RAD Studio 11.x. "Delphi 10.3" no `README.txt` refere-se à aula de referência, não ao projeto | `fontes/Agenda.dproj:4,221,76`; `README.txt` (raiz) |
| Plataforma efetiva | **Win32/Debug** (única com saída redirecionada) | `fontes/Agenda.dproj:106-112` (saída absoluta `C:\MyProjeto\Agenda\OutPut\DCU\`, ícone `Agenda_Icon2.ico`) |
| Ponto de entrada | `fontes/Agenda.dpr` (67 linhas) | `fontes/Agenda.dpr:34-66` |

## 2. Estrutura de diretórios da origem

| Pasta | Conteúdo relevante |
|---|---|
| `fontes/` | **26 `.pas`**, **17 `.dfm`**, `Agenda.dpr/.dproj/.dproj.local/.res/.identcache`, 4 ícones `.ico`, `libmysql.dll/.lib`, `unit_agendamento.vlb` (auxiliar de layout do IDE) |
| `fontes/Win32/Debug/` | Binários antigos: `Agenda.exe` (~17,7 MB) + 2 `.dcu` — resíduo de build anterior ao redirecionamento de saída |
| `fontes/__history/` | **377 arquivos** de backup do IDE (tipicamente 10 versões `~N~` por artefato) — **divergem** dos arquivos atuais (ver `03-technical-analysis.md` §8); não usar como fonte |
| `fontes/__recovery/` | 3 arquivos: cópia de `unit_relatorios.pas/.dfm` + `__recovery.ini` — experimento FastReport abandonado |
| `OutPut/DCU/` | Saída de build configurada: `Agenda.exe` (~31 MB), `Agenda.ini` (configuração gerada — contém senha; valor omitido), `Agenda_Icon2.ico`, ~165 `.dcu` (inclui centenas de `frx*/fs_*` de FastReport/FastScript compilados no ambiente) |
| `Script Banco de dados/MySQL/` | `Sql Criação Banco.txt` (forward engineering do MySQL Workbench) + `Dump20250507/` com 4 dumps por tabela (MySQL dump 8.0.38/servidor 5.7.43-log, 2025-05-07, com dados de teste) |
| `Script Banco de dados/Oracle/` | 4 DDLs Oracle (`Table1 - Clientes.txt` … `Table4 - Agendamento.txt`) — **não usados pelo runtime** (ver §5) |
| `ScreenShot/` | 11 imagens — ver `01-visual-analysis.md` |
| `img_icon/` | Banco de imagens-fonte (PNGs de banco de dados, SVG, `msg/Error_icon.png`, `msg/Warring_icon.png` [grafia literal]). Nenhum referenciado por caminho nas units; as imagens exibidas estão **embutidas nos `.dfm`** |
| `README.txt` (raiz) | Nota do autor: a aula de "visual moderno do DBGrid" (Delphi 10.3, SWH Sistemas) **não foi implementada** — os grids são `TDBGrid` padrão VCL |

## 3. Ponto de entrada e fluxo de execução da aplicação

`fontes/Agenda.dpr:34-66`:

1. `Application.Initialize`; `MainFormOnTaskbar := True`.
2. `CreateForm(Tform_dados, form_dados)` — o DataModule (`unit_dados`) é criado
   **antes** de qualquer form e instância `Conexao`/`Usuarios` (ver `03` §3).
3. Se `form_dados.Conexao.fnc_conectar_banco_dados` for verdade:
   cria `Tform_login`, `ShowModal`, cria `Tform_Principal`, libera o login,
   `Application.Run`.
   - Nuance: `Tform_Principal` é criado **incondicionalmente** após o
     `ShowModal` do login retornar. Os únicos fechamentos "sem entrar" são os
     handlers que chamam `Application.Terminate`
     (`unit_login.pas:Tform_login.spb_fecharClick`, `FormKeyDown` com ESC).
4. Senão: exibe mensagem de erro de conexão (`fnc_criar_menssagem`) e abre
   `Tform_configurarServidor` em `ShowModal`. O `Application.Terminate` está
   **comentado** (`Agenda.dpr:61`) — o programa termina após fechar a tela; em
   sucesso, a própria tela de configuração termina a aplicação exigindo
   reinício (ver `02` §7).

Anomalias do `.dpr` registradas como codificadas: l.12 traz
`System.SysUtils {form_configurarServidor}` (duplicação estranha) e a l.16 tem
comentário malformado embutido na linha de `uLoggerSingleton` — o mesmo defeito
parou no `.dproj` (tag `<Form>` corrompida).

## 4. Units do projeto (25 no `.dpr`/`.dproj`; lista idêntica nos dois)

**Domínio/dados (9):** `classe.conexao`, `classe.clientes`, `classe.profissionais`,
`classe.usuarios`, `classe.agendamento`, `classe.relatorios`, `unit_dados`
(DataModule), `unit_funcoes` (utilitários + globais), `uLoggerSingleton`
(**morto em uso** — compilado, nunca acionado).

**Formulários (16):** `unit_principal`, `unit_login`, `unit_mensagens`,
`unit_configurarServidor`, `unit_agenda` (consulta de agendamentos),
`unit_agendamento` (novo agendamento), `unit_agendamento_consulta` (seletor de
dia/hora), `unit_cliente_cadastro`, `unit_cliente_consulta`,
`unit_profissionais` (cadastro + lista na mesma tela), `unit_usuario_cadastro`,
`unit_usuario_consulta`, `unit_relatorios` (hub), e os 3 relatórios
`unit_relatorio_agendamento_periodo`, `unit_relatorio_agendamento_cliente`,
`unit_relatorio_agendamento_profissional` (sem código próprio — só o `.dfm` do
`TRLReport`).

Fora do `.dpr`: `fontes/Old_unit_dados.pas` (versão antiga de `unit_dados` com o
mesmo nome de unit — colisão se recolocada; manter fora). Nenhum form `.pas/.dfm`
está fora do `.dpr`.

Dimensões: `unit_principal.dfm` (14.251 linhas) e `unit_login.dfm` (10.192
linhas) são inflados por imagens PNG embutidas em texto; os demais DFMs têm
26–665 linhas.

## 5. Banco de dados — visão geral

Schema MySQL **`agenda`** (InnoDB, `utf8`), 4 tabelas, PKs `INT NOT NULL` **sem
`AUTO_INCREMENT`** (o código gera `MAX+1` manual — ver `02`/`03`), sem
constraints `UNIQUE`/`CHECK`. Detalhe completo das colunas em
`03-technical-analysis.md` §2.

Os scripts **Oracle** (`Script Banco de dados/Oracle/Table1..4`) criam as mesmas
4 tabelas em sintaxe Oracle, mas o runtime é **exclusivamente MySQL**:
`DriverID=MySQL` fixo e SQL usa funções MySQL (`concat()`,
`UPPER(concat(...))`) em `classe.profissionais.fnc_consulta`,
`classe.agendamento.fnc_consulta` e nas 3 queries de `classe.relatorios` —
incompatível com Oracle. Os DDLs Oracle são material paralelo/abandonado (a
intenção — migração futura ou material didático — **não é esclarecida pelos
fontes**; lacuna registrada).

Divergências já confirmadas entre as fontes do modelo:

| Campo | Script MySQL (`Sql Criação Banco.txt`) | Dump 2025-05-07 | Script Oracle |
|---|---|---|---|
| `clientes.nr_cep` | `VARCHAR(8)` | `varchar(50)` | `VARCHAR2(50)` |
| `clientes.nr_telefone2` | `VARCHAR(20)` | `varchar(50)` | `VARCHAR2(50)` |
| `usuarios.ds_senha` | `VARCHAR(10)` na criação | `varchar(255)` | `VARCHAR2(255)` |
| `usuarios.cd_permissao` | `TINYINT` via `ALTER TABLE` posterior (l.64) | presente | `CHAR(4)` |

`ds_senha VARCHAR(10)` do script de criação é incompatível com o MD5 de 32
caracteres gravado pelo código — o dump de 2025 já está com `varchar(255)`.

## 6. Configuração e arquivos externos em runtime

| Arquivo/pasta | Papel | Evidência |
|---|---|---|
| `Agenda.ini` (ao lado do exe) | `[Configuracao] Servidor/Base/Porta` e `[Acesso] Login/Senha`; senha ofuscada com XOR simétrico, chave embutida no código (valor omitido) | `classe.conexao.pas` (`fnc_ler_ArquivoIni`/`prcGravarArquivoIni` l.90-140) |
| `libmysql.dll` | Client library MySQL do FireDAC. A DLL local acompanha o fonte, mas o `VendorLib` do `.dfm` aponta para caminho absoluto de instalação do MySQL Server 5.7 | `fontes/libmysql.dll`; `unit_dados.dfm:7` |
| `<exe>\icones\*.png` | Ícones das mensagens (`HumanoDelete.png`, `HumanoAviso.png`, `HumanoConfirma.png`, `icon_erro.png`, `database_error.png`, `database_connection.png`). **A pasta `icones\` não existe versionada** no repositório — o carregamento não é protegido | `unit_funcoes.fnc_criar_menssagem`; `unit_mensagens.FormShow` |
| `Log.txt` (ao lado do exe) | Destinatário do `uLoggerSingleton` — **nunca acionado** | `uLoggerSingleton.pas` |

## 7. Dependências e bibliotecas (resumo — detalhe em `03` §7)

- **VCL/RTL:** `Vcl.Forms/StdCtrls/ExtCtrls/Buttons/Grids/DBGrids/DBCtrls/Mask/
  Dialogs`, `WinXCalendars` (`TCalendarPicker`), `pngimage`,
  `Datasnap.DBClient` (`TClientDataSet` da grade de disponibilidade).
- **FireDAC (MySQL):** `TFDConnection` único + `TFDPhysMySQLDriverLink` +
  `libmysql.dll` cliente.
- **Indy:** `TIdHashMessageDigest5` para o MD5 das senhas (`unit_funcoes.MD5`).
- **ACBr:** `ACBrCEP` (busca de CEP via web — **dependência de rede externa**),
  `ACBrValidador` (dígitos de CPF/CNPJ), `ACBrEnterTab` (Enter pula de campo).
- **FortesReport (`RLReport`):** os 3 relatórios atuais (`TRLReport` + `Preview`).
- **FastReport:** presente no ambiente (pacotes `frx*` no `.dproj`, `.dcu` em
  `OutPut/DCU/`, `frxSVGGraphic` em `unit_login.pas`) mas **nenhum `TfrxReport`
  no código atual** — só existiu no experimento abandonado de `__recovery`.
- **Pacotes do ambiente não usados** pelas units: DevArt (`dac290/odac290`),
  `siacPack`, `spd*`, `SynEditDR`, `VirtualTreesR`, TeeChart etc. (`.dproj` l.76).

## 8. Artefatos mortos ou residuais (não portar como fonte)

- `fontes/Old_unit_dados.pas` — fora do projeto, mesmo nome de unit (colisão).
- `uLoggerSingleton.pas` — no projeto, zero chamadores.
- `fontes/__history/` (377 arquivos) e `__recovery/` — backups/experimento;
  o histórico **não bate** com os arquivos atuais (ex.: `classe.clientes.pas.~9~`
  com 4.155 bytes × 10.024 atuais).
- `fontes/Win32/Debug/*`, `OutPut/DCU/frx*.dcu`/`fs_*.dcu` — resíduos de build.
- Ícones `Agenda_Icon.ico`, `Agenda_Icon1.ico`, `Agenda_Icon3.ico` — só
  `Agenda_Icon2.ico` é o ícone efetivo do exe.
- Campos mortos: `TAgendamento.usu_id_usuarios` (a escrita usa o global de
  sessão), `Tform_agendamento.Profissional` (declarado, nunca usado),
  `dbl_cmb_grupoUsuario` (invisível e sem fonte de dados).
- Dumps `Dump20250507/` com dados de teste — referência de dados, não código.

## 9. Lacunas de inventário

1. Versão exata do Delphi/RAD Studio não inequívoca nos artefatos (§1).
2. Intenção dos scripts Oracle não esclarecida (§5).
3. Pasta `icones\` de runtime não versionada (§6) — em máquina nova, a primeira
   mensagem tende a lançar exceção no `LoadFromFile` sem proteção.
4. Sem testes versionados, sem `.gitignore`/controle de versão visível na pasta
   e sem documentação de deploy além do exe + ini + dll + ícones implícitos.
