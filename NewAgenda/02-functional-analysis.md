# 02 — Análise funcional e regras de negócio

> **Método:** cada comportamento abaixo indica o arquivo/procedimento que o
> comprova em `C:\SiacDBManager\Agenda\fontes\`. Somente o que está codificado é
> regra; ausências são registradas como lacunas (§8), nunca como regra presumida.
> Credenciais literais são omitidas.
> **Estado:** concluído em 2026-12-09.

## 1. Visão funcional

Sistema desktop de agendamento ("SIAC AGENDAMENTO") com:

- autenticação por usuário/senha (com credencial master hardcoded) — §3
- CRUD de **clientes**, **profissionais** e **usuários** — §4–§6
- **agendamento** novo/consulta/exclusão por profissional (grade de horários
  08:00–17:45) — §7
- 3 **relatórios** de agendamentos (período, cliente, profissional) — §8
- **configuração do servidor** de banco (arquivo INI ao lado do exe) — §9

Não existe: edição de agendamento, controle de permissão por perfil em uso,
auditoria de exclusões, transações, controle de concorrência (ver §10).

## 2. Glossário mínimo (modelo de dados)

Schema MySQL `agenda` (`Script Banco de dados/MySQL/Sql Criação Banco.txt`):

- **`clientes`**: `id_cliente` PK; `ds_cliente`, `dt_nascimento`, `nr_cpf`,
  `nr_rg`, `nr_cep`, `ds_endereco`, `nr_numero`, `ds_complemento`, `ds_bairro`,
  `ds_cidade`, `ds_uf`, `nr_telefone`, `nr_telefone2`, `ds_obs`. Todos os demais
  campos aceitam NULL; PKs `INT NOT NULL` **sem `AUTO_INCREMENT`**.
- **`profissionais`**: `id_profissional` PK; `ds_profissional`,
  `ds_especialidade`, `nr_contato`.
- **`usuarios`**: `id_usuarios` PK; `ds_usuario`, `ds_login`, `ds_senha`,
  `cd_permissao` (adicionada depois via `ALTER TABLE`, l.64 do script).
- **`agendamento`**: `id_agendamento` PK; `cli_id_cliente`,
  `pro_id_profissional`, `usu_id_usuarios` (NOT NULL, FKs com
  `ON DELETE/UPDATE NO ACTION`); `dt_data`, `hr_hora CHAR(5)`, `ds_obs`.

Detalhe de tipos divergentes entre script/dump/Oracle em `00-inventory.md` §5 e
`03-technical-analysis.md` §2.

## 3. Autenticação (login)

Tela `unit_login.pas` (`Tform_login`), aberta antes da tela principal
(`Agenda.dpr:40-50`).

1. Usuário e senha são obrigatórios pela validação genérica de campos (§10.1).
2. `spb_confirmaLoginClick` (`unit_login.pas` l.74-85):
   - se usuário/senha forem a **credencial master fixa hardcoded** (literais no
     código — omitidos; usuário e senha idênticos), seta
     `var_gbl_nome_usuario := 'Administrador'` e fecha. **Esse caminho não seta
     `var_gbl_id_usuario`** (ver lacuna L3 em §9/`03` §8).
   - senão chama `form_dados.Usuarios.fnc_valida_login(edt_userName.Text,
     MD5(edt_userSenha.text))` (`classe.usuarios.pas` l.157-220).
3. `fnc_valida_login`: busca `usuarios WHERE ds_login = :p_ds_login` (Q11).
   - Não achou → mensagem "USUÁRIO OU SENHA INVÁLIDOS!".
   - Achou e `ds_senha` gravado = MD5 informado → seta os globais
     `var_gbl_nome_usuario`/`var_gbl_id_usuario` e retorna verdadeiro.
   - Senha divergente → mensagem "SENHA INVÁLIDA!".
   - Sem `except`: erro de banco propaga sem tratamento ao form de login.
4. Enter no campo de senha confirma; ESC ou `X` chamam `Application.Terminate`
   (`FormKeyDown` l.64-72; `spb_fecharClick` l.87-90).
5. Após o login, a tela principal exibe `Usuário: <var_gbl_nome_usuario>`
   (`unit_principal.FormShow`). **Nenhum controle por perfil**: `cd_permissao`
   nunca é lido para autorizar/habilitar botões — qualquer login válido
   (inclusive master) acessa todas as funções (`unit_principal.pas`).

## 4. Clientes

Telas: consulta/seletor `unit_cliente_consulta.pas` e cadastro
`unit_cliente_cadastro.pas`, sobre `classe.clientes.pas` (`TClientes`,
mapeamento 1:1 com a tabela).

### 4.1 Consulta e seleção

- Enter no campo de pesquisa executa `fnc_cosnulta` [sic] (Q1):
  `WHERE ds_cliente LIKE :p_texto OR ds_endereco LIKE :p_texto`, com
  `:p_texto = '%'+texto+'%'`. Grade: `Cód. | Nome Fantasia | Endereço`.
- **Duplo-clique** abre o cadastro para edição (§4.3).
- **DELETE** exclui após confirmação Sim/Não (`TClientes.prc_deleta`, Q4);
  em seguida o handler chama a reconsulta sem atribuir o retorno ao
  DataSource (reusa a mesma query global da classe) e, **incondicionalmente ao
  final, chama `btn_selecionaClick`** — qualquer tecla no grid tenta
  selecionar/fechar (`dbgrd...KeyDown` l.182-195). Comportamento codificado,
  provável defeito (registrado, não reproduzir como regra).
- Entrar no grid com dataset vazio mostra
  "Não existem dados para serem selecionados!" + `Abort`.
- **Como seletor** (`btn_selecionaClick` l.88-116): se aberto a partir do
  agendamento, grava `cli_id_cliente` no objeto `form_agenda.Agendamento`,
  preenche nome/telefones (somente leitura) do cadastro de agendamento e
  fecha; se a partir dos relatórios, grava `cli_id_cliente` no hub de
  relatórios. As checagens `form_x <> nil` sobre variáveis globais de form são
  frágeis (registrado como codificado).

### 4.2 Cadastro — campos e tipo de pessoa

Campos (`unit_cliente_cadastro.dfm`): nome, tipo de pessoa
(`Tipo_Pessoa: TRadioGroup` "Jurídica/Física/Outros", padrão Jurídica),
CPF/CNPJ (`medt_cpf_cnpj`), RG, data de nascimento, CEP, endereço,
complemento, número, bairro, cidade, UF, contato/celular, fixo, observação.
Componentes ACBr não-visuais: `ACBrValidador`, `ACBrCEP`, `TACBrEnterTab`.

Resolução da lacuna visual (`01` §6.3): **o tipo de pessoa não é persistido.**
- A máscara de `medt_cpf_cnpj` alterna em `Tipo_PessoaClick` (CNPJ
  `!99.999.999/9999-99`, CPF `!999.999.999/99`, Outros sem máscara) e o campo é
  limpo a cada troca.
- Na gravação, o conteúdo do campo (com máscara, como digitado) vai para a
  única coluna `nr_cpf` — não há coluna de tipo nem de CNPJ no schema.
- Na edição por duplo-clique, o tipo é inferido por `Length(nr_cpf) > 14`
  (Jurídica) senão Física; a máscara **não** é reaplicada.
- Mapeamento de telefones na gravação (como codificado): campo "contato" →
  `nr_telefone`; campo "fixo" → `nr_telefone2`.

### 4.3 Cadastro — validações existentes

- Obrigatórios genéricos (§10.1) para: nome, CPF/CNPJ, CEP*, endereço,
  complemento, bairro, cidade, UF. (*CEP é `TMaskEdit`: máscara "vazia" retorna
  o placeholder, logo raramente falha.)
- **Não validados** pela regra genérica: número e observação (Tag=5 **sem
  Hint** ⇒ ignorados), RG, telefones, data de nascimento.
- CPF/CNPJ na saída do campo (`medt_cpf_cnpjExit` l.89-126): remove não-dígitos
  (`fnc_sonumeros`); Jurídica valida como CNPJ, Física como CPF
  (`ACBrValidador`); "Outros" não valida. Inválido → **apenas mensagem** (não
  aborta, não foca; a gravação não revalida).
- CEP na saída (`medt_cepExit` l.192-219): havendo dígitos, `ACBrCEP.BuscarPorCEP`
  preenche endereço/bairro/cidade/UF e foca complemento; senão mensagem + foco
  (sem `Abort`; depende de rede/serviço externo).
- Nascimento na saída (`medt_dt_nascimentoExit`): `StrToDate` + reformatar;
  erro → mensagem + foco. **Atenção:** a gravação chama
  `StrToDate(medt_dt_nascimento.Text)` sem proteção — data vazia/máscara em
  branco lança exceção não tratada no handler de gravar.
- Sem validação de unicidade de CPF ou nome.

### 4.4 Gravação

`btn_confirmaClick` (l.128-185): valida obrigatórios → preenche a instância
`Clientes` **do form de consulta** (acoplamento) → operação `ALTERAR` se
`Clientes.id_cliente > 0`, senão `INSERIR` (`fnc_inserir_alterar`, Q2/Q3;
qualquer valor diferente de `'INSERIR'` cai no UPDATE) → sucesso: mensagem +
fecha; erro: mensagem com o erro retornado + foco no nome. Lacuna: o
`id_cliente` não é resetado ao abrir "Novo Cliente" na mesma sessão — pode
gravar como ALTERAR o cliente anterior (ver `03` §8).

## 5. Profissionais

Tela única `unit_profissionais.pas` (cadastro + lista no mesmo form), sobre
`classe.profissionais.pas` (`TProfissionais`).

- `FormShow` carrega a lista (`fnc_consulta('')`, Q5): busca por
  `ds_profissional LIKE '%texto%'`; expõe a coluna computada
  `UPPER(concat(ds_profissional,' - ',ds_especialidade)) AS ds_profissional2`,
  usada como `ListField` dos combos de seleção. Grade: `Cód. | Nome |
  Especialidade` (contato não exibido).
- Gravação (`btn_confirmaClick` l.64-105): nome/especialidade obrigatórios
  (genérico); grava em **maiúsculas** (`AnsiUpperCase`) e contato só com
  dígitos (`fnc_sonumeros` — sem máscara removida na persistência além disso);
  operação por `Id_Profissional > 0` no **singleton** do DataModule
  (`GetProfissional()`, ver `03` §3 — estado vazado entre aberturas).
- Edição: duplo-clique carrega nome/especialidade/contato/id no singleton.
- Exclusão: DELETE na grade → `prc_deleta` (Q7) com confirmação + reconsulta.
- Sem outras validações. O código exibido na grade vem de `MAX+1` manual na
  inserção (`fnc_proximo_codigo`, §10.3) — o DDL não tem auto-incremento.

## 6. Usuários

Telas `unit_usuario_consulta.pas` + `unit_usuario_cadastro.pas`, sobre
`classe.usuarios.pas` (`TUsuarios.fnc_operacoes_crud`, Q8–Q10).

- Consulta: Enter busca `WHERE ds_usuario LIKE '%texto%'`; grade
  `Cód. | Nome Usuário | Login Sistema` (senha/permissão não exibidas).
  Duplo-clique edita; DELETE exclui após confirmação (tipo 'CONFIRMA'); sem
  reconsulta explícita após excluir.
- Cadastro: nome, login, senha e confirmação obrigatórios (genérico); senha
  **mascarada** (`PasswordChar='*'`), campos em maiúsculas no `.dfm`.
  `senha <> confirma` → mensagem + foco + `abort`.
- Senha gravada em **MD5** (`unit_funcoes.MD5`, Indy). Na edição, o campo já
  vem preenchido com o **hash armazenado**; se o campo não foi alterado
  (comparação com `UpperCase(senha_original)`), mantém o hash; se foi, grava o
  MD5 do novo texto.
- **Grupo/nível de permissão:** o combo `dbl_cmb_grupoUsuario` está invisível
  (`Visible=False`), sem fonte de dados no `.dfm`, e a atribuição de
  `cd_permissao` na gravação está **comentada** — persiste o valor corrente da
  propriedade (padrão 0). Coluna/classe/queries existem, mas a permissão é
  **operacionalmente morta** (ver §3.5).
- Sem validação de unicidade de `ds_login`/`ds_usuario` (nem no código, nem
  `UNIQUE` no DDL).
- Operação por `id_usuarios > 0` no singleton do DataModule (mesmo vazamento
  de estado de §5).

## 7. Agendamentos

Classes/telas: `classe.agendamento.pas` (`TAgendamento`), `unit_agenda.pas`
(consulta), `unit_agendamento.pas` (novo), `unit_agendamento_consulta.pas`
(seletor de dia/hora). Ver `01` §3.2–§3.4 para o layout.

### 7.1 Regra central de disponibilidade

`TAgendamento.fnc_validar_agendamento(profissional, data, hora)` (Q14,
l.145-182): um horário está **livre se não existir** agendamento com o mesmo
`pro_id_profissional + dt_data + hr_hora`. É checada **duas vezes**: no seletor
de horário e na confirmação do cadastro. Não há validação de conflito por
cliente, de data passada, nem de faixa de hora no campo livre do cadastro
(máscara `99:99` aceita qualquer hora) — a faixa só é imposta pelos combos do
seletor (horas 08–17 × minutos 00/15/30/45) e pela grade de disponibilidade.

Gravador do agendamento: `usu_id_usuarios` recebe o **global de sessão**
`var_gbl_id_usuario` (não a propriedade da classe — l.220). Com o login master
(§3.2), grava `0` e tende a violar a FK para `usuarios`.

### 7.2 Consulta de agendamentos (`unit_agenda`)

- Ao abrir: carrega profissionais (`fnc_consulta('')`) e seta o calendário para
  hoje (`FormShow` l.203-207).
- Botão-ícone de profissionais (consulta por profissional+data): valida
  calendário não-vazio e profissional selecionado (mensagem + `Abort`); busca
  Q12 (`WHERE A.PRO_ID_PROFISSIONAL=:p_id_profissional AND A.DT_DATA=:p_data
  ORDER BY A.HR_HORA`, join com clientes/profissionais); depois **monta a grade
  de horários vazios** (`fnc_montar_agenda`, §7.4) e funde os lançamentos reais
  por `Locate('hr_hora', ...)` (segunda chamada redundante à mesma consulta).
  Resultado: grade 08:00–17:45 com ocupados/livres. (Na captura `01` §3.2, a
  grade aparece só com ocupados porque o filtro exibido não é o que alimenta a
  busca por data — o comportamento codificado é o deste item.)
- Busca por cliente (botão-ícone ou Enter no campo): exige texto; Q13
  (`WHERE C.DS_CLIENTE LIKE '%nome%' ORDER BY C.DS_CLIENTE`). Se vazio no Enter,
  seta `'%'` — com um segundo bloco `begin` sem `else`, a consulta executa
  sempre (registrado como codificado).
- **DELETE** na grade exclui (`prc_deleta_agendamento`, Q16, com confirmação) e
  deixa a grade em branco (`DataSet := nil`) — **não reconsulta**.
- **Não existe edição de agendamento**: só criar e excluir (sem UPDATE no
  código — Q15 é INSERT; editar = excluir e reinserir manualmente).

### 7.3 Novo agendamento (`unit_agendamento`, wizard 1-2-3)

1. **Profissional**: combo `TDBLookupComboBox` (`ListField=ds_profissional`,
   sem especialidade neste form); botão-ícone abre o cadastro de profissionais.
2. **Dia e horário**: lidos das máscaras somente leitura (`medt_agendamentoData`
   `!99/99/9999`, `medt_horaAgendamento` `!99:99` — **sem Tag=5**, logo fora da
   validação genérica); o botão-ícone abre o seletor (§7.5), que exige
   profissional antes (mensagem + `Abort`) e devolve profissional/data/hora/
   observação. Calendário do cadastro sincroniza a máscara de data no
   `OnChange`.
3. **Cliente**: campo somente leitura preenchido **somente** pela seleção na
   consulta de clientes (§4.1), que grava `cli_id_cliente` no objeto
   `form_agenda.Agendamento` (acoplamento: esta tela só funciona aberta a
   partir de `unit_agenda`) e preenche telefone/celular **exibidos, nunca
   persistidos** (o INSERT não tem telefones). `Observações` é editável.
4. **Confirmar** (`btn_confirmaClick` l.73-129): validação genérica →
   `fnc_validar_agendamento` → seta profissional/data/hora/obs no objeto de
   `form_agenda` → `fnc_inserir` (Q15; id por `MAX+1`). Sucesso: mensagem +
   fecha. Ocupado: "DIA OU HORA DO AGENDAMENTO JÁ UTILIZADO!" + foco. Erro:
   mensagem com o texto retornado + foco na hora.

### 7.4 Grade de horários comerciais

`TAgendamento.fnc_montar_agenda` (l.244-272): gera slots
`08:00, 08:15, …, 17:45` (hora 8..17 × minutos 0/15/30/45) num `TClientDataSet`
em memória. **Horário comercial embutido no código, sem tabela de configuração.**

### 7.5 Seletor de dia/hora (`unit_agendamento_consulta`)

- Exige profissional selecionado (mensagem + `Abort` nos handlers do calendário
  e do combo); ao escolher profissional/data, lista os horários **ocupados**
  do profissional na data (Q12) na grade `Horário | Cliente`.
- Combos de hora (08–17) e minutos (00/15/30/45); `StrToTime(hora:minuto)`
  inválido → mensagem + `Abort`; calendário vazio → `Abort`.
- Se livre (`fnc_validar_agendamento`), copia de volta para o cadastro
  profissional/observação/data/hora e fecha; senão mensagem de horário já
  utilizado.
- Acoplamento: o lookup do seletor usa o `dataSource_profissionais` de
  `form_agendamento` (DFM l.86) e a consulta usa `form_agenda.Agendamento` —
  só funciona na cadeia do §7.3.

## 8. Relatórios

Hub `unit_relatorios.pas` + 3 telas `TRLReport` (FortesReport) sem código
próprio (só o `.dfm`), sobre `classe.relatorios.pas` (Q17–Q19).

- **Tipos** (`cmb_tipo_relatorio`): "Agendamento por Período",
  "Agendamentos por Clientes", "Agendamentos por Profissionais". O tipo
  habilita/desabilita cliente/profissional e zera o outro id
  (`cmb_tipo_relatorioCloseUp`).
- **Período**: datas inicial/final obrigatórias (genérico) e não-vazias por
  `fnc_sonumeros`; validadas no `OnExit` (`StrToDate`); duplo-clique preenche
  hoje; calendários sincronizam os campos.
- **Cliente**: selecionado pela consulta de clientes (§4.1, modo seletor).
  **Profissional**: combo (`ListField=ds_profissional`, sem especialidade).
- Validações **ausentes**: seleção de cliente/profissional nos modos 1/2 não é
  Tag=5 nem validada antes da consulta (modo cliente sem seleção usa id 0;
  modo profissional sem seleção passa `KeyValue` nula como `Integer` — erro
  não tratado no handler). Início ≤ fim é checado por **comparação
  lexicográfica do texto** `DD/MM/YYYY` (l.105) — registrado como codificado.
- **Saída** (`btn_confirmaClick` l.72-189): monta o título do período e, nos
  modos 1/2, cliente/profissional; executa Q17/Q18/Q19 (join de 4 tabelas
  incluindo `U.DS_USUARIO` "Agendado por", `ORDER BY data, hora`); exibe total
  de registros; `Preview` do FortesReport. Colunas impressas:
  Período — Data/Hora/Profissional/Cliente/Agendado por;
  Cliente — Data/Hora/Profissional/Agendado por;
  Profissional — Data/Hora/Cliente/Agendado por.
  `DS_OBS`, `DS_PROFISSIONAL2` e especialidade são selecionados mas **não
  impressos**.
- Sem capturas de tela dos relatórios (lacuna visual — layout só pelos `.dfm`).

## 9. Configuração do servidor e sessão

Tela `unit_configurarServidor.pas` (acessível pela Home e no caminho de falha
de conexão da abertura — `Agenda.dpr`).

- O painel "Configuração Atual" é preenchido do INI (`fnc_ler_ArquivoIni`,
  `FormShow` l.131-143) — inclusive a senha do banco **decodificada e exibida
  em texto claro** num campo somente leitura (falha da origem; não reproduzir).
- `Confirmar` (`btn_confirmaClick` l.84-123): valida os 5 campos (genérico) →
  copia para `Conexao` → grava o INI (`prcGravarArquivoIni`, senha via XOR) →
  tenta conectar (`fnc_conectar_banco_dados`). Sucesso: mensagem "conexão
  estabelecida… O Sistema precisará ser reiniciado!" + `Application.Terminate`
  (o INI novo só vale na próxima abertura). Falha: mensagem com `MsgErro` + foco
  no caminho.
- Sem INI ao abrir, a aplicação cai nesta tela (via `Agenda.dpr`).
- Senha do INI: XOR simétrico com chave literal embutida no código (chave/valores
  omitidos nesta documentação) — `classe.conexao.pas`/`unit_funcoes.Criptografia`.

## 10. Regras transversais codificadas

### 10.1 Campos obrigatórios genéricos

`unit_funcoes.prcValidarCamposObrigatorios(Form)`: percorre os componentes do
form; só valida quem tem **`Tag=5` e `Hint <> ''`** (`TEdit` vazio após remover
caracteres especiais; `TMaskEdit` com `Text=''` — na prática máscaras vazias
retornam o placeholder e raramente falham; `TComboBox`/`TDBLookupComboBox` com
`Text=''`). Falha → `ShowMessage('Falta preencher o campo: '+Hint)` + foco +
`Abort`. **Tag=5 sem Hint não é validado** (ex.: número/observação do cliente;
campo de consulta de clientes/usuários). Cobertura por form em `03` §6.

### 10.2 Confirmações e mensagens

Toda confirmação de exclusão e todo feedback passam por
`fnc_criar_menssagem` → `Tform_menssagens` modal (Sim/Não; `Tipo='OK'` esconde
o "Não" e renomeia o botão — `unit_mensagens.pas`, `unit_funcoes.fnc_criar_menssagem`):
clientes, profissionais, agendamentos e usuários exigem confirmação antes do
DELETE. Ícones são carregados de `<exe>\icones\*.png` **sem proteção** — a
pasta não é versionada (lacuna L1 em `03` §8).

### 10.3 Geração de chave primária

`unit_funcoes.fnc_proximo_codigo(Tabela, Campo)` (Q20): `SELECT MAX(Campo)` por
**concatenação literal** de tabela/campo; retorna `MAX+1` (ou 1 se vazio).
Usado por todas as inserções. Sem sequência/auto-incremento/transação; a
liberação da query está comentada (vazamento por chamada) e a conexão é
desconectada/reconectada a cada chamada. Duas inserções concorrentes colidem.

### 10.4 Tratamento de erros (fluxos principais)

- Escritas retornam `Boolean + out Erro` (clientes/profissionais/usuários) ou a
  string de erro (agendamento): `except → Erro := E.Message` — a **mensagem
  original da exceção** (FireDAC/MySQL) é exibida ao usuário. Nenhum erro é
  engolido silenciosamente nos fluxos principais de escrita.
- Consultas, deletes e `fnc_valida_login` **sem `except`** nos métodos e
  majoritariamente também nos forms — a exceção propaga ao handler padrão do
  Delphi (ex.: violar FK ao excluir cliente/profissional com agendamentos).
- Sem transações (`StartTransaction/Commit/Rollback`: zero ocorrências), sem
  retry/timeout configurado, sem log efetivo (logger morto).

## 11. Regras que NÃO existem no código (não presumir na migração)

Unicidade de login/CPF (não há e-mail no modelo); conflito de cliente no mesmo
horário; bloqueio de agendamento no passado; limite de antecedência; faixas
para além das impostas pelos combos; permissões por perfil (`cd_permissao`
morta); auditoria de exclusões; edição de agendamento; telefone do cliente no
agendamento (só exibido); tipo de pessoa persistido (só máscara/UI).
