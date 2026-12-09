# Cadastro no banco de dados — mapa cadastral

> **Estado em 08/12/2026:** mapa de leitura do domínio cadastral do Oracle,
> gerado para servir de base ao NewSiacDbManager. Fontes: metadados e
> contagens no Oracle (`ORCL`, via SQL*Plus, somente leitura), ERP Siac e
> subsistemas Delphi em `C:\sistemas` (`Siac\Fontes`, `OS\Fontes`), legado
> `SiacDBManager` em `C:\MyProjeto\SiacDBManager\Fontes` e o código atual em
> `src-tauri/src/infrastructure/oracle.rs`. O banco **não tem comentários**
> em tabelas/colunas: os nomes de blocos são inferidos dos nomes das colunas
> e do uso nos formulários Delphi — onde a evidência é indireta, o texto diz
> “inferido”. Nenhum dado pessoal foi lido: só metadados e contagens.

## 1. Como ler este mapa

O banco é compartilhado pelo ERP Siac e vários apps Delphi (vendas, estoque,
ordens de serviço, fiscal, PDV, cobrança). A parte **cadastral** — os
registros mestres que os demais módulos apenas consomem — separa-se em três
domínios:

| Domínio | Entidade principal | Onde fica | Formulários Delphi (ERP) |
|---|---|---|---|
| **Pessoas — física e jurídica** | `CADASTROS` (+ complementos) | §3 | `Clientes.pas`, `Fornecedores.pas` (sobre `BaseCadastros.pas`) |
| **Produtos** | `PRODUTOS` | §4 | `Produtos.pas`, `AltProdutos*.pas` |
| **Serviços** | `PRODUTOS` com `TIPO_CADASTRO='S'` + módulo OS | §5 | `CadastroServicos.pas`; execução em `C:\sistemas\OS` |

### Schemas: atenção antes de qualquer decisão

As mesmas tabelas existem em `ADMIN` (schema da conexão atual), em
`SIAC_SIMPLES` e em `SIAC_SUPLEMENTO` (e uma versão reduzida em `CONFAT`).
A estrutura é praticamente a mesma, mas os volumes e a integridade não:

| Tabela | Colunas | `ADMIN` (linhas reais) | `SIAC_SUPLEMENTO` (linhas reais) |
|---|---:|---:|---:|
| `CADASTROS` | 282 | 102 | 11.478 |
| `CADASTROS1` | 182 | 2.314 (**2.212 órfãos**) | 11.468 (0 órfãos) |
| `PRODUTOS` | 442 / 438 | 108 | 20.658 |
| `PRODUTOS_EMPRESAS` | 38 | 108 | 61.974 |
| `ESTOQUES` | 53 | 108 | 61.974 |

O `ADMIN` tem 1 única empresa (102 cadastros é recorte/base de gestão); o
`SIAC_SUPLEMENTO` é a base completa e coerente. **Decisão pendente nº 1:**
definir qual schema o NewSiacDbManager trata como base dos cadastros. Este
documento usa o `ADMIN` como referência estrutural e cita o `SUPLEMENTO`
quando o volume muda a conclusão.

---

## 2. Domínio Pessoas — física e jurídica

### 2.1 Uma única tabela para PF e PJ

Pessoa física e pessoa jurídica **não têm tabelas separadas**. Ambas vivem
em `CADASTROS`, distinguidas por `TIPO_PESSOA`:

| Código | Significado | Evidência |
|---|---|---|
| `J` | Jurídica (default da coluna) | combo no form de clientes (`Jurídica/Física/Outros`, `Clientes.dfm`) |
| `F` | Física | idem |
| `O` | Outros | idem (`Outros`) |
| `L` | Legado: permitido no CHECK, sem item no combo atual e sem linhas no `SIAC_SUPLEMENTO` | CHECK `CKTIPOPESSOASCAD`; distribuição SUP: F=7.016, J=4.462 |

O documento (CPF/CNPJ) principal fica na própria PK `CADASTRO_ID
VARCHAR2(18)`: a máscara do campo no form alterna com F/J — “CGC/CPF –
pressione F (física) ou J (jurídica) para alterar máscara”
(`Clientes.dfm`, `eCADASTRO_ID`). Não existe coluna `CNPJ`/`CPF` do
cadastro principal; só `CPF_CONJUGE` e `CPF_SOCIO1..3`.

A PK é composta: **`CADASTRO_ID` + `COMPL_CADASTRO_ID VARCHAR2(2)`**. O
complemento permite mais de um registro para o mesmo documento (ex.:
cliente e fornecedor com complementos distintos, matriz/filial). Todas as
tabelas do domínio usam esse par como chave.

### 2.2 O papel do cadastro: `TIPO_CADASTRO` (12 códigos)

CHECK `CKTIPO_CADASTROS` aceita `A B C D E F I T O L R P`. Significados
confirmados nos formulários Delphi (rádios de `Clientes.dfm`/
`Fornecedores.dfm`, decode do relatório `unit_RelCadastros.dfm` do legado e
consultas no ERP):

| Código | Papel | Evidência principal |
|---|---|---|
| `A` | Cliente / Fornecedor / Indústria | decode do relatório; rádio nos dois forms |
| `B` | Fornecedor / Indústria | idem |
| `C` | Cliente | idem |
| `D` | Cliente / Transportadora | idem |
| `E` | Fornecedor / Convênio | idem |
| `F` | Fornecedor | idem |
| `I` | Indústria | idem |
| `O` | Convênio | idem |
| `T` | Transportadora | idem |
| `L` | **Avalista** (garantidor/fiador) | `Clientes.pas`: busca avalistas em `RELACIONA_CLIENTE_AVALISTA` filtrando `C.TIPO_CADASTRO='L'` |
| `R` | **Operadora de cartão** | `Fornecedores.pas`: `RbOperadoraCartao.Checked := TIPO_CADASTRO='R'` |
| `P` | **Responsável técnico** | `Fornecedores.pas`: `rbtRespTecnico.Checked := TIPO_CADASTRO='P'` |

Cada formulário oferece só o subconjunto coerente (o de clientes: C, A, D,
O, E; o de fornecedores: F, I, A, T, B, E, D, R, P). Distribuição real
(SUPLEMENTO): C=6.371, F=1.966, B=1.785, A=1.163, T=144, D=17, O=11,
L=14, I=2, R=1, P=1, E=0.

> **Não há código para “Prestador de Serviços”.** Prestação/execução de
> serviço é tratada no módulo OS (§4.2), com técnico/comissão próprios —
> não confunda com o papel `P`, que é responsável técnico cadastral.

### 2.3 PF × PJ dentro do `CADASTROS` (282 colunas)

A mesma ficha serve aos dois tipos; os blocos abaixo são **predominantes**
(inferidos pelo nome — o banco não impõe obrigatoriedade por tipo, tudo é
nullable exceto a PK):

| Aplicabilidade | Blocos de colunas |
|---|---|
| **Comuns (PF e PJ)** | Identidade/vínculo (`EMPRESA_ID`, `CODIGO_CLIENTE`, `CODIGO_NO_FORNECEDOR`, `TIPO_CADASTRO`, `SITUACAO`), nome (`RAZAO_SOCIAL`, `FANTASIA`), endereços FAT e COB completos, contatos (`E_MAIL`, `SITE`, `CELULAR`, fones), condições comerciais (condição, prazos, descontos, comissões), crédito/cobrança (limite, SPC, bloqueio, portador), referências comerciais/bancárias/pessoais, auditoria (`DATA_HORA_ALTERACAO` etc.) |
| **Predominante PF** | Documentos pessoais (`IDENTIDADE`, `ORGAO_EXPEDIDOR`, `DATA_EXPEDICAO`), dados pessoais (`DT_NASCIMENTO`, `ESTADO_CIVIL`, `SEXO`, `NACIONALIDADE`, `NATURALIDADE`), bloco **cônjuge** inteiro (nome, CPF, RG, nascimento, trabalho, renda), **pai/mãe**, tempo de residência (`ANOS_RESIDENCIA`, `MESES_RESIDENCIA`), `RENDA_CONJUGE` |
| **Predominante PJ** | `INSC_ESTADUAL`, `TIPOIE`, `DT_FUNDACAO_EMPRESA`, `CODIGO_SUFRAMA`, `TIPO_ICMS` e alíquotas de ICMS/ST, `REGIAO_ID` |
| **Sócios 1–3 (PF ou PJ)** | bloco repetido 3×: nome, CPF, RG/expedição, nascimento, endereço/fone de cada sócio |

`SITUACAO` é texto livre, sem CHECK (valores vistos: `Normal`, `Inativo`,
`So A vista`). Os formulários `Clientes.pas` e `Fornecedores.pas` são
telas diferentes sobre os **mesmos datasets** (`QCadastroCompl` =
`CADASTROS`, `QCadastro1Compl` = `CADASTROS1`, via módulo compartilhado).

### 2.4 Tabelas do domínio Pessoas

| Tabela | Col. | Papel | PK / vínculo |
|---|---:|---|---|
| `CADASTROS` | 282 | Ficha principal PF/PJ (blocos da §2.3) | PK `CADASTRO_ID+COMPL_CADASTRO_ID`; FKs: empresa, cidades FAT/COB, condição, rota, tipo cliente, tipo fornecedor, vendedor (funcionário), portador |
| `CADASTROS1` | 182 | Extensão 1:1: fiscal (contribuinte, inscrição municipal/SUFRAMA), contatos por área (compras/financeiro/vendas/NF-e), banco/PIX, transporte/TARE, convênios específicos, descontos/prazos 7–12 | mesma PK, **sem FK** para `CADASTROS` (ver §6) |
| `CADASTROS_COMPL` | 6 | Complemento esparso: só `DT_ULT_COMPRA` + trio de auditoria | PK idem, FK→`CADASTROS`; existe para ~metade dos cadastros |
| `CADASTROS_EMPRESAS` | 9 | Vínculo cadastro × empresa com situação especial fiscal (ICMS/IPI/ISSQN/PIS), tabela e plano de contas **por empresa** | PK tripla (+`EMPRESA_ID`), FKs→`CADASTROS` e `EMPRESAS` |
| `UTILIZACOES_CADASTROS` | 3 | Papéis de uso via lookup `UTILIZACOES` — **mecanismo morto**: 0 linhas nas três bases, lookup com 1 linha (`COMPUTADOR`) no `ADMIN`, nenhuma FK | PK tripla; ignorar (o papel real é `TIPO_CADASTRO`) |
| `CADASTROS_HIST` | 5 | Histórico campo a campo (valor novo) de 10 campos, via triggers AFTER UPDATE | PK + campo/data; FK→`CADASTROS` |
| `CADASTROS_AUD_JN` | 163 | Jornal da linha `:OLD` (157 colunas) + contexto de sessão, em UPDATE/DELETE | trigger `CADASTROS_AUD_JN` no `CADASTROS` |

Satélites cadastrais (whitelist de protegidas do legado,
`Classe.LimparMovimento.pas`, e FKs de entrada): `RELACIONA_CLIENTE_AVALISTA`,
`CLIENTES_VENDEDORES`, `CONTATOS_CLIENTES`, `CLIENTE_OBSERVACAO`,
`GRUPO_CLIENTES`/`ITENS_GRUPO_CLIENTES`, `SITUACAO_ESPECIAL`,
`IMAGENS_CLIENTES`, `DEPENDENTES`, `CONVENIADOS`, `CLIENTES_AUTORIZACAO_NFE`,
`BLOQUEIOS`, `LISTA_NEGRA`, `SIAC_CLIENTE_OCORRENCIAS`, `SIAC_NEGATIVACAO`.

### 2.5 Correlação completa — tudo que o `TFormClientes` liga ao cadastro

Auditoria de 08/12/2026 em `Clientes.pas` (9.232 linhas) +
`Clientes.dfm` (11.358), no módulo compartilhado
`C:\sistemas\Repositorio\_ModuloCadastro.pas/.dfm` (onde vivem
`QCadastroCompl`/`QCadastro1Compl`) e nos datasets de apoio de
`ModuloDeDados4` (`QClientes`). Contagens do `ADMIN` (reais).

**Anatomia do form:** 9 abas fixas/não-desabilitáveis
(`Clientes.pas:29-32`): Dados Principais, Dados Principais 1, Endereços,
Dados Comerciais, Dados Pessoais, Internet, Cônjuge, Dados
complementares, Dados especiais — as abas Pessoais/Cônjuge são o lado PF
da ficha; os mesmos datasets alimentam `Fornecedores.pas`.

**Datasets locais do form e da ficha:**

| Dataset | Tabelas | Uso |
|---|---|---|
| `QCadastroCompl` (compartilhado) | `CADASTROS` | ficha principal; pesquisa `PPCadastroCompl` filtra tipos A/C/O/D/E |
| `QCadastro1Compl` (compartilhado) | `CADASTROS1` | complemento 1:1 |
| `QClientes` (`ModuloDeDados4`) | `CADASTROS` LEFT JOIN `CADASTROS_COMPL` | listagem/pesquisa de clientes — é a `DT_ULT_COMPRA` do `CADASTROS_COMPL` que aparece na lista |
| `ppCadastrosEmpresas`/`qryCadastrosEmpresas` (compartilhado) | `CADASTROS_EMPRESAS` | grid de situações especiais por empresa (botões ICMS/IPI/ISSQN/PIS-COFINS) |
| `QUtilizacoes_Cadastros` (local) | `UTILIZACOES_CADASTROS ⋈ CADASTROS ⋈ UTILIZACOES` | grid de utilizações do form (mesmo com 0 linhas no ADMIN) |
| `QImagensClientes` (local) | `IMAGENS_CLIENTES` | aba de imagens (uso frequente no `.pas`) |
| `QryHistoricoAlteracoes` (local) | `CADASTROS_AUD_JN` (`SELECT * … ORDER BY DTA_ALTERACAO DESC`) | aba Histórico |
| `QClientesRemetente` (local) | `CADASTROS` | remetente/destinatário COT de terceiros (campos `*_COT` do `CADASTROS1`) |
| `QEmpresa_Uso` (compartilhado) | `EMPRESAS` | empresa em uso/parâmetros da sessão |

**Lookups chamados pelas pesquisas/botões do form** (11 botões de cidade —
FAT, COB, pai/mãe, trabalho, cônjuge, sócio 1–3, referência 1–3 — todos
para a mesma tabela):

| Campo | Tabela lookup | PK · colunas · linhas (ADMIN) | FK no `CADASTROS`? |
|---|---|---|---|
| `CIDADE_FAT_ID`, `CIDADE_COB_ID` e demais cidades | `CIDADES` | `CIDADE_ID` · 19 · 11.667 | sim (só FAT/COB) |
| estado via cidade | `ESTADOS` | `ESTADO_ID` · 41 · 30 | indireto |
| `CONDICAO_ID`, `CONDICAO_ACUMULATIVO` | `CONDICOES` | `CONDICAO_ID` · 67 · 63 | sim / não |
| `PORTADOR_ID` | `PORTADORES` | `PORTADOR_ID` · 62 · 7 | sim |
| `REGIAO_ID` | `REGIOES` | `REGIAO_ID` · 6 · 1 | não |
| `ROTA_ID` | `ROTAS` | `ROTA_ID` · 11 · 3 | sim |
| `TIPO_CLIENTE_ID` | `TIPOS_CLIENTES` | `TIPO_CLIENTE_ID` · 7 · 5 | sim (o lookup “grupo de clientes” do form é esta tabela) |
| `VENDEDOR_ID`, `VENDEDOR_EXTERNO` | `FUNCIONARIOS` | `FUNCIONARIO_ID` · 118 · 22 | sim / não |
| `SEGMENTO_ID` (no `CADASTROS1`) | `SEGMENTOS` | `SEGMENTO_ID` · 2 · 120 | não |
| `RETENCAO_FEDERAL_ID` (no `CADASTROS1`) | `RETENCOES_FEDERAIS` | `RETENCAO_FEDERAL_ID` · 7 · 1 | não |
| `PAIS_FAT_ID` (no `CADASTROS1`) | `PAISES` | `PAIS_ID` · 7 · 5 | sim (no `CADASTROS1`) |
| `TRANSPORTADORA_ID+COMPL` (no `CADASTROS1`) | `CADASTROS` tipo `T` | PK de pessoas | não |
| `SITUACAO_ESPECIAL_*` (no `CADASTROS_EMPRESAS`) | `SITUACAO_ESPECIAL` | `SITUACAO_ID` · 6 · 20 | não |

**Satélites e grids próprios do form:**

| Área | Tabelas (colunas · linhas ADMIN) | Observação |
|---|---|---|
| Utilizações | `UTILIZACOES_CADASTROS` (3 · 0) + `UTILIZACOES` | grid local do form, junção interna das 3 tabelas |
| Imagens | `IMAGENS_CLIENTES` (PK cadastro+compl+imagem · 6 · 0), `IMAGENS` (3) | sem FK retornada no ADMIN |
| Observações | `CLIENTE_OBSERVACAO` (PK cadastro+compl · 8 · **1.427**) | sem FK retornada; SQL direto no `.pas` |
| Vendedores do cliente | `CLIENTES_VENDEDORES` (PK +vendedor · 4 · 0, FK) | grid + flag `RELCLIENTE_VENDEDOR_CAD_CLI` no `CADASTROS1` |
| Avalistas | `RELACIONA_CLIENTE_AVALISTA` (4 · 0; sem PK/FK retornada) | busca avalista em `CADASTROS` com `TIPO_CADASTRO='L'` (`Clientes.pas:3767`) |
| Autorização NF-e | `CLIENTES_AUTORIZACAO_NFE` (PK +`CNPJ_CPF` · 4 · 0, FK) | handler de tipo de pessoa da autorização |
| Grupos de clientes | `GRUPO_CLIENTES` (PK `GRUPO_ID` · 3 · 0) + `ITENS_GRUPO_CLIENTES` (PK grupo+cadastro · 3 · 0, FK) | distinto do lookup `TIPOS_CLIENTES` acima — as duas tabelas coexistem |
| Histórico/auditoria | `CADASTROS_AUD_JN` (aba Histórico) + `CADASTROS_HIST` direto no `.pas`: a função `TeveAlteracaoEmAlgumCampoNaoPermitido` bloqueia reeditar campo restrito já alterado hoje, e há `DELETE` de manutenção do histórico no gravar | 5 · 15 linhas no ADMIN |
| Frequência de visitas | `MOB_FREQ_VISITAS` (PK cadastro+compl · 9 · 42) | grid de uso mobile no form |
| Convênio/dependentes | `DEPENDENTES` (PK cliente+conveniado+dependente · 16 · 0, FK) | botão de conveniados do form |
| Bloqueio/lista/ocorrências | `BLOQUEIOS` (PK +`LINHA_ID` · 7 · 0, FK), `LISTA_NEGRA` (PK cadastro · 9 · 0, FK), `SIAC_CLIENTE_OCORRENCIAS` (PK quíntupla · 12 · 0, FK), `RELACIONAMENTOS` (PK `CONTATO_ID` · 12 · 0, FK), `CONTATOS_CLIENTES` (15 · 0, sem PK/FK retornada — satélite por whitelist, sem referência direta localizada no `.pas` desta auditoria) | |
| Consultas pontuais no `.pas` | `NOTAS_FISCAIS`, `SIAC_CUPONS_NAO_EMITIDOS` (1 uso cada) | consultas internas do form |

---

## 3. Domínio Produtos

Serviço/produto compartilham a mesma base (§4); aqui, o produto em si.

| Tabela | Col. | Papel | PK |
|---|---:|---|---|
| `PRODUTOS` | 442 | Ficha do produto: nome/descrição, códigos (barra, GTIN, fábrica, original, ANVISA/MS/DCB), grupo/linha/marca, **fabricante e fornecedor → `CADASTROS`** (com complemento), NCM → `CODIGOS_FISCAIS`, princípio ativo (farma), custos e preços globais, grade/cor, produto pai/similar, controles (SNGPC/entorpecente/psicotrópico no segmento farma), dimensões/peso, auditoria | `PRODUTO_ID NUMBER(38,0)` |
| `PRODUTOS_EMPRESAS` | 38 | Parâmetros **por empresa**: grupos fiscais (ICMS/IPI/ISSQN/PIS-COFINS/IBS-CBS/IS), CEST, CST IPI, importação/FCI, flags (`DESCONTINUADO`, `BLOQUEAR_PRODUTO`, `UTILIZA_LOTE/SERIAL`), `ESTOQUE_MAXIMO` | `PRODUTO_ID+EMPRESA_ID` (FKs→`PRODUTOS`, `EMPRESAS`, `GRUPO_ISSQN`) |
| `ESTOQUES` | 53 | Posição **por empresa**: saldos (atual, mínimo, reserva, bloqueado, pendente), entradas/saídas do mês e curva 01–12, **preço vigente por empresa** (`NOVO_PRECO*` + desconto máx.), inventário, localização | `EMPRESA_ID+PRODUTO_ID` (FK→`PRODUTOS`) |

Detalhes que importam para modelagem:

- **Preço existe em três lugares**: global em `PRODUTOS.CUSTO_VENDA*`
  (o código atual do NewSiacDbManager expõe `CUSTO_VENDA AS PRECO`), por
  empresa em `ESTOQUES.NOVO_PRECO*`, e por tabela/cliente em
  `TABELA_PRODUTOS_PRECOS`/`ITENS_TABELA_PRECO`/`PRODUTOS_CLIENTES`.
  Decidir a fonte antes de qualquer tela de preço.
- `MARCA_ID` tem índice mas **sem FK** para `MARCAS`; a maioria dos
  `GRUPO_*_ID` do `PRODUTOS_EMPRESAS` também é sem FK (só `GRUPO_ISSQN`
  tem). `PRODUTO_ID` é `NUMBER(*)` (sem precisão) no `PRODUTOS_EMPRESAS`
  e `NUMBER(38,0)` nas demais.
- Triggers relevantes: `PRODUTOS_AUD_JN` (jornal UPDATE/DELETE),
  `INSERIR_PRODUTOS_HIST`, `ALTERA_PRECO_PRODUTO`, `PRODUTOS_CK_EMPRESAS`,
  `SIAC_EXPPRODUTOS*` (auditoria, com bypass no modo `EXPSIAC`);
  no `PRODUTOS_EMPRESAS`, `PRODUTOS_EMPRESAS_AUD_JN` e sincronização com
  livros fiscais (`ATUALIZA_GPISCOFINS_LIVROS`); no `ESTOQUES`,
  `ALTERA_ESTOQUES`, `PLUG4MARKET_ESTOQUES`, `SIAC_EXPESTOQUES*`.

### 3.1 Correlação completa — tudo que o formulário do produto liga

Auditoria de 08/12/2026 em `C:\sistemas\Siac\Fontes\Produtos.pas` (14.249
linhas) e `Produtos.dfm` (15.385): a ficha é o dataset `QProdutos`, as
pesquisas (`Pt*`/`Pp*`) vêm do módulo compartilhado (`ModuloCadastros`) e
há grids próprios de imagens, tributação, SIAI, culturas e Marketplace.
Contagens abaixo são do `ADMIN` (reais), colunas idem.

**Junções da query principal `QProdutos`** (`Produtos.dfm:12762-12784`,
outer joins `(+)` — lookup vazio não bloqueia o produto):

| Tabela (alias) | Liga via | FK no BD? |
|---|---|---|
| `CADASTROS` (F) fabricante, `CADASTROS` (FO) fornecedor | `FABRICANTE_ID+COMPL_CADASTRO_ID`, `FORNECEDOR_ID+COMPL_FORNECEDOR_ID` | sim (ambas) |
| `GRUPOS` (G) | `GRUPO_ID` | sim |
| `LINHAS` (L) | `LINHA_ID` | sim |
| `PRODUTOS` (PAI, auto-junção) | `PRODUTO_PAI` (=`PRODUTO_ID` se nulo) | coluna, sem FK |
| `CORES` (C) | `COR_ID` | não |
| `MARCAS` (M) | `MARCA_ID` (nome: `DESCRICAO_REDUZIDA` ou fantasia do fabricante) | não |
| `PRINCIPIO_ATIVO` (PA) | `PRINCIPIO_ID` | sim |
| `PRODUTOS_FAMILIAS` (PF) | `FAMILIA_ID` | não |
| `CLASSIFICACAO_PRODUTOS` (CP) | `CLASS_PRODUTOS_ID` | não |

**Lookups e classificações chamados pelas pesquisas do form:**

| Campo do produto | Tabela lookup | PK / colunas / linhas | FK? |
|---|---|---|---|
| `MARCA_ID` | `MARCAS` | `MARCA_ID` · 8 · 3 | não |
| `GRUPO_ID` | `GRUPOS` | `GRUPO_ID` · 19 · 18 | sim |
| `LINHA_ID` | `LINHAS` | `LINHA_ID` · 50 · 8 | sim |
| `UNIDADE` (texto) | `UNIDADES` | `UNIDADE` · 2 · 7 | não |
| `COR_ID` + `GRADE_ID`/`TAMANHO` | `CORES` (10 · 3) e grade: `ITENS_GRADE` (2), `CAPA_GRADE` (1), `CARACTERISTICAS_GRADE` (0), `FATORES_CONVERSAO_GRADES` (1) — parâmetro `UTILIZA_GRADE_PRODUTOS` | `COR_ID` | não |
| `FAMILIA_ID` | `PRODUTOS_FAMILIAS` | `FAMILIA_ID` · 2 · 0 | não |
| `CLASS_PRODUTOS_ID` | `CLASSIFICACAO_PRODUTOS` | `CLASS_PRODUTOS_ID` · 6 · 0 | não (máscara de classificação é client-side: `CdsClasse_Produtos`) |
| `PRINCIPIO_ID` | `PRINCIPIO_ATIVO` | `PRINCIPIO_ID` · 7 · 2 | sim |
| Fabricante / fornecedor / indústria / laboratório | `CADASTROS` (pesquisas `PtFornecedores`/`PtIndustrias`/`PtLaboratorios` filtram por tipo no módulo compartilhado) | PK de pessoas | sim |
| Estado (tributação) | `ESTADOS` | `ESTADO_ID` · 41 · 30 | — |

**Códigos alternativos, imagens, conversões, endereços e extensões:**

| Área | Tabelas / colunas correlatas |
|---|---|
| Códigos | `CODIGO_BARRAS` (PK `CODIGO_BARRA+PRODUTO_ID` · 7 · 116; principal em `PRODUTOS.CODIGO_BARRA`/`CODIGO_GTIN`) · `CODIGO_ORIGINAIS` (2 · 0; parâmetro `UTILIZA_VARIOS_CODORIG`; principal `CODIGO_ORIGINAL/FABRICA`) · `PRODUTOS_NVE` + `CODIGOS_FISCAIS_NVE` (NVE) |
| Imagens/descrição | `IMAGENS_PRODUTOS` (+`IMAGENS`) · `DESCRICAO_PRODUTOS` (9 · 1.058) · `CARACTERISTICAS_PRODUTO` (6 · 247) |
| Conversão de unidade | `FATORES_CONVERSAO` (PK produto+unid. saída/entrada · 5) e `FATORES_CONVERSAO_ETIQ`; colunas `UNIDADE_ORIGEM/DESTINO`, `QTD_EMBALAGEM`, `FATOR_MUTIPLICACAO` |
| Endereços/depósitos | `ENDERECOS_ESTOQUE` (PK produto+depósito+endereço · 14 · 0), `ESTOQUES_ENDERECOS` (15 · 0), `DEPOSITOS`/`DEPOSITOS_PRODUTOS` (PK empresa+produto · 10) — parâmetros `UTILIZA_DEPOSITOS`/`USA_VARIOS_ENDERECO_ESTOQUE`; movimentos exibidos no form: `MOVIMENTO_DEPOSITOS`, `ITENS_MOVIMENTO`, `ESTOQUES_LOTE` |
| Lote/série e kits | `LOTE_PRODUTO`/`ESTOQUES_LOTE`, `ESTOQUES_SERIAL`/`SERIAIS`, `IDENTIFICADORES_LOTES` (PK `LOTE_ID` · 12); kits: `CAPA_KITS`/`ITENS_KITS` (colunas `CUSTO_*_KIT`) |
| Fornecedores do produto | `SIAC_PRODUTOS_FORNECEDORES` (10 · 630) e `SIAC_PRODUTOS_UND_FORN` (6 · 89), além do fornecedor principal |
| Preço/histórico | `ALT_PRECO_PRODUTOS` (14 · 765 — log de alterações de preço, inferido pelo nome), `PRODUTOS_HIST`, `PRODUTOS_AUD_JN`, `PRODUTOS_EMPRESAS_AUD_JN`; seguradoras: `PRODUTOS_SEGURADORAS` (6 · 0) + seguradora em `CADASTROS` |
| Industrial (SIAI/PCP) | `SIAI_PRODUTOS` (41: MPS/MRP, palete, validade, curva ABC), `SIAI_ETAPAS_PRODUCAO`, `SIAI_ITENS_FICHA_TECNICA`/`SIAI_ITENS_FICHA_DECOMPOSICAO`, `SIAI_ORDENS_MATERIAIS` |
| Agro / Marketplace ML / tintas | `PRODUTOS_CULTURAS` + colunas `*_AGRORECEITA`; `CATEGORIA_TECNOSPEED`, `CORES_TECNOSPEED`, `TAMANHOS_TECNOSPEED` (classificação Mercado Livre); `EMBALAGEM_SELFCOLOR` e colunas `*_SELFCOLOR` |
| Relacionamentos | `RELACIONAMENTOS_APLICACAO`/`RELACIONAMENTOS_UTILIZACAO`, `SIMILARES` (tabela existente; relação de similares também em `PRODUTO_SIMILAR`) |
| Lookup tabelas de preço | `TABELA_PRECOS` (1 linha) com `TABELA_PRODUTOS_PRECOS`/`ITENS_TABELA_PRECO`/`PRODUTOS_CLIENTES` (ver §3) |

**Parte tributária em geral:**

- **NCM:** `PRODUTOS.CODIGO_FISCAL` (FK) → `CODIGOS_FISCAIS` (45 col.,
  PK `CODIGO_FISCAL_ID`, 12.918 linhas; pesquisa `PpCodigosFiscais` e
  versão órgão público `CODIGO_FISCAL_ORGAO_PUBLICO`) + colunas
  `NCM`/`NCM_ANTIGO`; validação por `NCMS_VALIDOS` (PK `NCM` · 2 · 6).
- **CEST:** `PRODUTOS.CODIGO_CEST` e `PRODUTOS_EMPRESAS.CODIGO_CEST` →
  `CODIGOS_CEST` (PK `CEST` · 2 · 807; pesquisa `PtCodigosCest`/`btnCest`),
  sem FK declarada nos dois lados.
- **Classes fiscais:** `CLASSE_FISCAL`, `_INTERESTADUAL`, `_CONSUMIDOR`,
  `_INTER_CONSUMIDOR`, `_ENTRADA`, `_ORGAO_PUBLICO` (inteiros em
  `PRODUTOS`, sem FK; máscara client-side `CdsClasse_Produtos`).
- **Embutido em `PRODUTOS` (sem tabela):** alíquotas ICMS
  (`ALIQUOTA_ICMS_INT/EXT/RED/RED_EXT/RED_EXT_CONS/IMOBILIZADO`,
  `BENEFICIO_ALIQ_ICMS`, `PERC_ICMS*`, `CALCULO_DESCONTO_ICMS40`,
  `FC_ICMS_CREDITO`); CSOSN do Simples (`CSOSN_EST_REVENDA/CONSUMIDOR`,
  `CSOSN_INT_REVENDA/CONSUMIDOR`, `CSOSN_CLIENTE_SIMPLES`,
  `CSOSN_RECEITA_SUPERADA`); IPI (`PERCENTUAL_IPI`, `VALOR_IPI`,
  `CST_IPI_ENTRADA/SAIDA/NT/SUSP_ENT/SUSP_SAI`, `EX_IPI`,
  `ENQUADRAMENTO_IPI`, `FC_IPI*`); PIS/COFINS (`ALIQ_PIS/COFINS`,
  `PERC_PIS/COFINS`, `FC_PIS/COFINS`, `SIT_TRIB_PIS/COFINS`,
  `CODIGO_NATUREZA_PROD_PIS` + lookup `QNatureza`); ISSQN de serviços
  (`ALIQUOTA_REDUCAO_ISSQN`, `ISENTO_ISSQN`); formação de preço tributária
  (`PERC_PIS/COFINS/ICMS/CPFM/IRRF/CONTRIBUICAO_SOCIAL`, `MARK_UP_*`).
- **Grupos tributários por empresa** (`PRODUTOS_EMPRESAS.*_ID` → grupo →
  itens-matriz; grids `qryTributacao*` do form decodificam estado de
  destino, tipo de cliente, situação especial, origem e tipo de saída):

| Coluna (PEP) | Grupo (col · linhas) | Itens-matriz (col · linhas) | FK? |
|---|---|---|---|
| `GRUPO_ICMS_ID` | `GRUPO_ICMS` (8 · 9) | `ITENS_GRUPO_ICMS` (44 · 48) PK grupo+estado+tipo cliente+sit. especial+tipo saída+NCM+origem | não |
| `GRUPO_IPI_ID` | `GRUPO_IPI` (7 · 1) | `ITENS_GRUPO_IPI` (15 · 1) PK idem s/ origem | não |
| `GRUPO_ISSQN` | `GRUPO_ISSQN` (6 · 2) | `ITENS_GRUPO_ISSQN` (20 · sem PK retornada) | **sim** |
| `NEW_GRUPO_PIS_COFINS_ID` | `NEW_GRUPO_PISCOFINS` (7 · 2) | `NEW_ITENS_GRUPO_PISCOFINS` (27 · 3) PK grupo+estado+tipo pessoa+sit. esp.+CFOP+movimento+NCM | não |
| `GRUPO_IBSCBS_ID` | `GRUPO_IBSCBS` (8 · 4) | `ITENS_GRUPO_IBSCBS` (31 · 17) | não |
| `GRUPO_IS_ID` | `GRUPO_IS` (7 · 0) | `ITENS_GRUPO_IS` (11 · 0) | não |
| `GRUPO_TRIBUTARIO_ID` / `GRUPO_PIS` | sem tabela homônima localizada no `ADMIN` | — | não (pendente) |

- **Por estado:** `TRIBUTACAO_PROD_ESTADOS` (22 col., PK
  `PRODUTO_ID+ESTADO_ID`, 0 linhas no `ADMIN`) + lookup `ESTADOS`;
  parâmetros `CLASSE_FISCAL_POR_ESTADO`, `UTILIZA_NOVA_TRIB_ICMS`,
  `SINCRONIZAR_NOVA_TRIBUTACAO` aparecem no form.

Fora do cadastro: ~90 tabelas `*PRODUTO*`/`*ESTOQUE*` de movimentação e
módulos (`ITENS_PEDIDO`, `POSICAO_ESTOQUE`, `LOTE_MOVIMENTO`, `PCP_*`,
`PCR_*`, `SIAI_*`, `WMS_*`, `LIV_PRODUTOS*`, `API_PRODUTOS_*`, views de
relatório). Não modelar como cadastro.

---

## 4. Domínio Serviços

### 4.1 O serviço é um produto especial — não há tabela `SERVICOS`

Não existe tabela de cadastro de serviços. O serviço é um registro de
`PRODUTOS` com **`TIPO_CADASTRO='S'`** (produto é `'P'`; contagens:
`ADMIN` P=105/S=3, `SUPLEMENTO` P=20.645/S=13). O formulário
`CadastroServicos.pas` do ERP edita exatamente isso: dataset `QServicos`
sobre `PRODUTOS` + complementos em `PRODUTOS_EMPRESAS` por empresa
+ `CARACTERISTICAS_PRODUTO`. Campos específicos do serviço na ficha:
`TEMPO_PREVISTO`, `COMISSAO_VISTA`/`COMISSAO_PRAZO`, `INCIDE_COMISSAO`,
`CLISTSERV`, `ATIVIDADE_ECONOMICA`, `CNAE`, `CODIGO_OPERACAO_NFSE`,
`ENVIAR_DADOS_IMOVEL_NFSE`, `TIPO_TRIBUTACAO_ISS`, natureza/base de crédito
PIS/COFINS (`NATUREZA_CREDITO_PIS_COFINS`, `BASECALCULOCREDITO`), colunas
`SERVICO_PIS_COFINS_CUMULATIVO`, `SERV_IR_RETIDO`, `SERV_CSSL_RETIDO`, e
por empresa `GRUPO_ISSQN`, `NEW_GRUPO_PIS_COFINS_ID`, `GRUPO_IBSCBS_ID`,
`BLOQUEAR_PRODUTO`. O módulo só aparece quando o parâmetro
`UTILIZA_MODULO_SERVICOS='S'` (visto em `ConfigNF.pas`, `Clientes.pas`).

### 4.2 Execução: módulo OS (ordens de serviço)

A execução do serviço vive no app `OS` (`C:\sistemas\OS`), sobre tabelas
`OS_*` — consumo, não cadastro: `OS_CAPA_OS` (155 col., capa da OS;
FK→`CADASTROS` como cliente), `OS_ITENS_OS` (29), `OS_BENS` (38),
`OS_CONTRATOS_CAPA` (31) com `OS_CONTRATOS_SERVICOS` (8) e
`OS_CONTRATOS_PRODUTOS` (14), `OS_AGENDASERVICOS` (3), a view
`OS_PRODUTOSERVICO` (3), além de checklist/laudos/comissões
(`OS_TECNICO_COMISSAO`, 13). O “prestador” executante, nesse desenho, é
técnico/comissão da OS — a confirmar no código do app `OS` antes de
modelar qualquer vínculo (hoje inferido apenas dos nomes).

---

## 5. Relações entre os domínios

| Relação | Como |
|---|---|
| Produto → Pessoa (fabricante/fornecedor) | `PRODUTOS.FABRICANTE_ID+COMPL_CADASTRO_ID` e `FORNECEDOR_ID+COMPL_FORNECEDOR_ID` → PK de `CADASTROS` |
| Produto × Empresa | `PRODUTOS_EMPRESAS` e `ESTOQUES` (1 linha por produto×empresa) |
| Produto × Pessoa (cliente) | `PRODUTOS_CLIENTES`, `ITENS_TABELA_PRECO` |
| Serviço executado | `OS_ITENS_OS`/`OS_CONTRATOS_SERVICOS` consomem `PRODUTOS` (`TIPO_CADASTRO='S'`); capa liga o cliente (`CADASTROS`) |
| Pessoa × Empresa | `CADASTROS.EMPRESA_ID` (principal) + `CADASTROS_EMPRESAS` (N:N com situação fiscal) |
| Financeiro/vendas → Pessoa | 56 FKs de entrada em `CADASTROS` no `ADMIN` (`FINANCEIRO`, `CAPA_PEDIDO`, `CREDITOS`, …); 66 FKs de entrada em `PRODUTOS` (`ITENS_PEDIDO`, kits, lotes, OS, …) |

## 6. Integridade: o que o banco **não** garante

1. **`CADASTROS1` sem FK** para `CADASTROS`: no `ADMIN`, 2.212 de 2.314
   linhas são órfãs (no `SUPLEMENTO`, íntegro). Join 1:1 só é seguro no
   `SUPPLEMENTO`; no `ADMIN`, usar EXISTS/`LEFT JOIN` consciente.
2. **`UTILIZACOES_CADASTROS` morta** (0 linhas, sem FKs, lookup vazio):
   papel real é `TIPO_CADASTRO`. Não construir nada sobre ela.
3. **FKs lógicas ausentes**: `MARCA_ID`, `REGIAO_ID`, cidades de
   sócio/cônjuge/referências, `TRANSPORTADORA_ID`/`CODIGO_CONTABIL` no
   `CADASTROS1`, `SEGMENTO_ID`, `RETENCAO_FEDERAL_ID`,
   `GRUPO_TRIBUTARIO_ID`, `SITUACAO_ESPECIAL_*`/`TABELA_ID` no
   `CADASTROS_EMPRESAS`, grupos fiscais do `PRODUTOS_EMPRESAS` (exceto
   ISSQN), e no domínio de pessoas `CLIENTE_OBSERVACAO`,
   `IMAGENS_CLIENTES`, `CONTATOS_CLIENTES` (sem PK) e
   `RELACIONA_CLIENTE_AVALISTA` (sem PK/FK retornada no `ADMIN`).
   Integridade, onde existe, é por convenção/aplicação.
4. **Duplicações de coluna entre tabelas**: `DT_ULT_COMPRA`
   (`CADASTROS`×`CADASTROS_COMPL`), trio de auditoria repetido
   (`CADASTROS`/`CADASTROS1`/`CADASTROS_COMPL`, + `*_OUTROS` no
   `CADASTROS`), `PRAZO_1..6`/`PCT_DESCONTO_1..6` e endereços de
   referência (`CADASTROS`×`CADASTROS1`), `CODIGO_SUFRAMA` ×
   `INSCRICAO_SUFRAMA`. Definir a fonte canônica por campo antes de telas.
5. **Texto livre sem CHECK**: `CADASTROS.SITUACAO`; `TIPO_PESSOA='L'`
   aceito no CHECK mas sem uso atual. Tipos `NUMBER(*)` sem precisão em
   colunas legadas.
6. **442 colunas em `PRODUTOS`** misturam verticais (farma, pneus…):
   coluna de um segmento é nula nos demais — telas devem filtrar por
   segmento/flag, não exibir a ficha inteira.

Decisões pendentes para o NewSiacDbManager: (a) schema alvo (§1);
(b) fonte canônica do preço (§3); (c) como tratar órfãos/duplicações do
`CADASTROS1` na leitura; (d) confirmar o papel “prestador/executor” no
módulo OS (§4.2).

## 7. Uso atual no NewSiacDbManager

Implementado hoje (leitura, SQL fixo no Rust): resumo de empresas com
contagens de `CADASTROS`, `FUNCIONARIOS`, `FINANCEIRO`, produtos por
empresa (`PRODUTOS⋈PRODUTOS_EMPRESAS`) e soma de `ESTOQUES.ESTOQUE_ATUAL`;
prévia de produtos ativos (`PRODUTOS` com `ATIVO='S'`, `CUSTO_VENDA AS
PRECO`). Não há CRUD de pessoas/produtos/serviços — este mapa é a base
para desenhá-los respeitando os blocos acima e preservando o erro
original do Oracle em qualquer leitura futura.

## Fontes e evidências

- Oracle `ORCL` (SQL*Plus, metadados `ALL_*`/`DBA_*` e `COUNT(*)` agregados):
  schemas `ADMIN`/`SIAC_SIMPLES`/`SIAC_SUPLEMENTO`, 08/12/2026.
- ERP Siac: `C:\sistemas\Siac\Fontes\` — `Clientes.pas/.dfm`,
  `Fornecedores.pas/.dfm`, `BaseCadastros.pas`, `CadastroServicos.pas/.dfm`,
  `Produtos.pas`; app OS: `C:\sistemas\OS\Fontes\OS.dpr`.
- Legado: `Classe.LimparMovimento.pas` (whitelist),
  `Classe.MovimentoFinanceiro.pas`, `classe.ManagerDeleteEmpresa.pas`,
  `unit_RelCadastros.dfm` (decode de tipos), `Principal.pas`.
- Atual: `src-tauri/src/infrastructure/oracle.rs`
  (`COMPANIES_SQL`, `ACTIVE_PRODUCTS_SQL`).

## Apêndice A — Inventário completo de colunas (`ADMIN`)

> Gerado dos metadados do Oracle em 08/12/2026 (mesma extração das seções
> acima). `NUMBER(*)` = precisão/escala não declaradas (legado).
> `OS_PRODUTOSERVICO` é uma **view** (3 colunas); as demais são tabelas.

### Pessoas (PF/PJ)

#### `CADASTROS` (282 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `ACUMULATIVO` | CHAR(1) | sim | `'N'` |
| 2 | `ALIQUOTA_ICMS_SUBS_TRIB` | NUMBER(15,2) | sim | — |
| 3 | `ALIQUOTA_ICMS_SUBS_TRIB_CRE` | NUMBER(15,2) | sim | — |
| 4 | `AVISO` | VARCHAR2(160) | sim | — |
| 5 | `BAIRRO_COB` | VARCHAR2(30) | sim | — |
| 6 | `BAIRRO_CONJUGE` | VARCHAR2(30) | sim | — |
| 7 | `BAIRRO_FAT` | VARCHAR2(30) | sim | — |
| 8 | `BAIRRO_PAI_MAE` | VARCHAR2(30) | sim | — |
| 9 | `BAIRRO_SOCIO1` | VARCHAR2(40) | sim | — |
| 10 | `BAIRRO_SOCIO2` | VARCHAR2(40) | sim | — |
| 11 | `BAIRRO_SOCIO3` | VARCHAR2(40) | sim | — |
| 12 | `BAIRRO_TRABALHO` | VARCHAR2(30) | sim | — |
| 13 | `CADASTRO_ID` | VARCHAR2(18) | NÃO | — |
| 14 | `CALCULAR_JUROS` | CHAR(1) | sim | `'N'` |
| 15 | `CALCULAR_MULTA` | CHAR(1) | sim | `'N'` |
| 16 | `CANAL_VENDAS_MICHELIN` | CHAR(2) | sim | — |
| 17 | `CARGO` | VARCHAR2(40) | sim | — |
| 18 | `CARGO_CONJUGE` | VARCHAR2(40) | sim | — |
| 19 | `CELULAR` | VARCHAR2(10) | sim | — |
| 20 | `CEP_COB` | VARCHAR2(10) | sim | — |
| 21 | `CEP_CONJUGE` | VARCHAR2(10) | sim | — |
| 22 | `CEP_FAT` | VARCHAR2(10) | sim | — |
| 23 | `CEP_SOCIO1` | VARCHAR2(10) | sim | — |
| 24 | `CEP_SOCIO2` | VARCHAR2(10) | sim | — |
| 25 | `CEP_SOCIO3` | VARCHAR2(10) | sim | — |
| 26 | `CEP_TRABALHO` | VARCHAR2(10) | sim | — |
| 27 | `CIDADE_COB_ID` | NUMBER(38,0) | sim | — |
| 28 | `CIDADE_FAT_ID` | NUMBER(38,0) | sim | — |
| 29 | `CIDADE_ID_CONJUGE` | NUMBER(*,*) | sim | — |
| 30 | `CIDADE_ID_PAI_MAE` | NUMBER(38,0) | sim | — |
| 31 | `CIDADE_ID_TRABALHO` | NUMBER(*,*) | sim | — |
| 32 | `CIDADE_SOCIO1` | NUMBER(*,*) | sim | — |
| 33 | `CIDADE_SOCIO2` | NUMBER(*,*) | sim | — |
| 34 | `CIDADE_SOCIO3` | NUMBER(*,*) | sim | — |
| 35 | `COB_TAXA_EMI_BOL` | CHAR(1) | sim | `'N'` |
| 36 | `CODIGO_CLIENTE` | NUMBER(38,0) | sim | — |
| 37 | `CODIGO_NO_FORNECEDOR` | VARCHAR2(18) | sim | — |
| 38 | `CODIGO_SUFRAMA` | VARCHAR2(20) | sim | — |
| 39 | `COMPLEMENTO_END_COB` | VARCHAR2(20) | sim | — |
| 40 | `COMPLEMENTO_END_FAT` | VARCHAR2(20) | sim | — |
| 41 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | NÃO | — |
| 42 | `COMPRADOR_NOME` | VARCHAR2(40) | sim | — |
| 43 | `CONCEDER_DESCONTO_ICMS` | CHAR(1) | sim | `'N'` |
| 44 | `CONCEDER_PROMOCAO` | CHAR(1) | sim | `'N'` |
| 45 | `CONDICAO_ACUMULATIVO` | NUMBER(*,*) | sim | — |
| 46 | `CONDICAO_ID` | NUMBER(38,0) | sim | — |
| 47 | `CONTATO` | VARCHAR2(2000) | sim | — |
| 48 | `CONTA_CONTABIL` | VARCHAR2(5) | sim | — |
| 49 | `CONTA_DEBITO` | VARCHAR2(5) | sim | — |
| 50 | `CONVENIADOS` | NUMBER(38,0) | sim | `0` |
| 51 | `CPF_CONJUGE` | VARCHAR2(14) | sim | — |
| 52 | `CPF_SOCIO1` | VARCHAR2(14) | sim | — |
| 53 | `CPF_SOCIO2` | VARCHAR2(14) | sim | — |
| 54 | `CPF_SOCIO3` | VARCHAR2(14) | sim | — |
| 55 | `CX_POSTAL_FAT` | VARCHAR2(10) | sim | — |
| 56 | `DATA_ADMISSAO` | DATE | sim | — |
| 57 | `DATA_ADMISSAO_CONJUGE` | DATE | sim | — |
| 58 | `DATA_EXPEDICAO` | DATE | sim | — |
| 59 | `DATA_EXPEDICAO_SOCIO1` | DATE | sim | — |
| 60 | `DATA_EXPEDICAO_SOCIO2` | DATE | sim | — |
| 61 | `DATA_EXPEDICAO_SOCIO3` | DATE | sim | — |
| 62 | `DATA_HORA_ALTERACAO` | DATE | sim | `SYSDATE` |
| 63 | `DATA_HORA_ALTERACAO_OUTROS` | DATE | sim | — |
| 64 | `DATA_NASCIMENTO_COMPRADOR` | DATE | sim | — |
| 65 | `DATA_NASCIMENTO_CONJUGE` | DATE | sim | — |
| 66 | `DATA_SPC_REALIZADO` | DATE | sim | — |
| 67 | `DATA_VALIDADE_CADASTRO` | DATE | sim | — |
| 68 | `DDD_COB` | VARCHAR2(4) | sim | — |
| 69 | `DDD_CONJUGE` | VARCHAR2(4) | sim | — |
| 70 | `DDD_FAT` | VARCHAR2(4) | sim | — |
| 71 | `DDD_SOCIO1` | VARCHAR2(4) | sim | — |
| 72 | `DDD_SOCIO2` | VARCHAR2(4) | sim | — |
| 73 | `DDD_SOCIO3` | VARCHAR2(4) | sim | — |
| 74 | `DDD_TRABALHO` | VARCHAR2(4) | sim | — |
| 75 | `DESCTO_DUPLICATA` | NUMBER(15,2) | sim | — |
| 76 | `DESTACAR_RETENCAO` | CHAR(1) | sim | `'S'` |
| 77 | `DIA_FATURAR` | NUMBER(2,0) | sim | `1` |
| 78 | `DIA_FECHAMENTO_AC1` | VARCHAR2(3) | sim | — |
| 79 | `DIA_FECHAMENTO_AC2` | VARCHAR2(3) | sim | — |
| 80 | `DIA_FECHAMENTO_AC3` | VARCHAR2(3) | sim | — |
| 81 | `DIA_FECHAMENTO_AC4` | VARCHAR2(3) | sim | — |
| 82 | `DIA_RECEBER` | NUMBER(2,0) | sim | `1` |
| 83 | `DT_CADASTRO` | DATE | sim | `TRUNC(SYSDATE)` |
| 84 | `DT_FECHAMENTO_ACUMULATIVO` | DATE | sim | — |
| 85 | `DT_FUNDACAO_EMPRESA` | DATE | sim | — |
| 86 | `DT_NASCIMENTO` | DATE | sim | — |
| 87 | `DT_NASC_SOCIO1` | DATE | sim | — |
| 88 | `DT_NASC_SOCIO2` | DATE | sim | — |
| 89 | `DT_NASC_SOCIO3` | DATE | sim | — |
| 90 | `DT_POS_VENDA` | DATE | sim | — |
| 91 | `DT_PREVISTA_PARA_COBRANCA` | DATE | sim | — |
| 92 | `DT_ULT_COMPRA` | DATE | sim | — |
| 93 | `DT_VISITA` | DATE | sim | — |
| 94 | `EMPRESA_ALTERACAO` | VARCHAR2(18) | sim | — |
| 95 | `EMPRESA_ALTERACAO_OUTROS` | VARCHAR2(18) | sim | — |
| 96 | `EMPRESA_ID` | VARCHAR2(18) | sim | — |
| 97 | `EMPRESA_TRABALHO_CONJUGE` | VARCHAR2(40) | sim | — |
| 98 | `ENDERECO_COB` | VARCHAR2(65) | sim | — |
| 99 | `ENDERECO_FAT` | VARCHAR2(65) | sim | — |
| 100 | `ENDERECO_PAI_MAE` | VARCHAR2(40) | sim | — |
| 101 | `ENDERECO_SOCIO1` | VARCHAR2(40) | sim | — |
| 102 | `ENDERECO_SOCIO2` | VARCHAR2(40) | sim | — |
| 103 | `ENDERECO_SOCIO3` | VARCHAR2(40) | sim | — |
| 104 | `ENDERECO_TRABALHO` | VARCHAR2(40) | sim | — |
| 105 | `ESTADO_CIVIL` | CHAR(1) | sim | `'0'` |
| 106 | `ESTADO_ID_CONJUGE` | VARCHAR2(2) | sim | — |
| 107 | `ESTADO_ID_TRABALHO` | VARCHAR2(2) | sim | — |
| 108 | `E_MAIL` | VARCHAR2(150) | sim | — |
| 109 | `FANTASIA` | VARCHAR2(40) | sim | — |
| 110 | `FONE_DADOS_FAT` | VARCHAR2(15) | sim | — |
| 111 | `FONE_FAX_FAT` | VARCHAR2(15) | sim | — |
| 112 | `FONE_OUTROS` | VARCHAR2(15) | sim | — |
| 113 | `FONE_REFERENCIA_COMERCIAL` | VARCHAR2(15) | sim | — |
| 114 | `FONE_REFERENCIA_COMERCIAL2` | VARCHAR2(15) | sim | — |
| 115 | `FONE_REFERENCIA_COMERCIAL3` | VARCHAR2(15) | sim | — |
| 116 | `FONE_REFERENCIA_COMERCIAL4` | VARCHAR2(15) | sim | — |
| 117 | `FONE_SOCIO1` | VARCHAR2(15) | sim | — |
| 118 | `FONE_SOCIO2` | VARCHAR2(15) | sim | — |
| 119 | `FONE_SOCIO3` | VARCHAR2(15) | sim | — |
| 120 | `FONE_VOZ_COB` | VARCHAR2(15) | sim | — |
| 121 | `FONE_VOZ_FAT` | VARCHAR2(15) | sim | — |
| 122 | `FONE_VOZ_FAT_CHAVE` | VARCHAR2(15) | sim | — |
| 123 | `FONE_VOZ_REFERENCIA` | VARCHAR2(15) | sim | — |
| 124 | `FONE_VOZ_REFERENCIA2` | VARCHAR2(15) | sim | — |
| 125 | `FONE_VOZ_REFERENCIA3` | VARCHAR2(15) | sim | — |
| 126 | `FONE_VOZ_TRABALHO` | VARCHAR2(15) | sim | — |
| 127 | `FONE_VOZ_TRABALHO_CONJUGE` | VARCHAR2(15) | sim | — |
| 128 | `HISTORICO_CONTABIL` | VARCHAR2(4) | sim | — |
| 129 | `IDENTIDADE` | VARCHAR2(20) | sim | — |
| 130 | `IDENTIDADE_CONJUGE` | VARCHAR2(20) | sim | — |
| 131 | `IDENTIDADE_SOCIO1` | VARCHAR2(20) | sim | — |
| 132 | `IDENTIDADE_SOCIO2` | VARCHAR2(20) | sim | — |
| 133 | `IDENTIDADE_SOCIO3` | VARCHAR2(20) | sim | — |
| 134 | `IMP_ENDERECO_CONVENIO` | CHAR(1) | sim | `'0'` |
| 135 | `INSC_ESTADUAL` | VARCHAR2(15) | sim | — |
| 136 | `INSTRUCAO_PROTESTO` | VARCHAR2(1) | sim | `'S'` |
| 137 | `LAYOUT_PEDIDO` | CHAR(1) | sim | — |
| 138 | `LIB_BLOQUEIO_ATRASO` | CHAR(1) | sim | `'N'` |
| 139 | `LIMITE_CREDITO` | NUMBER(15,2) | sim | `0.01` |
| 140 | `LOCAL_TRABALHO` | VARCHAR2(40) | sim | — |
| 141 | `LOCAL_TRABALHO_CONJUGE` | VARCHAR2(40) | sim | — |
| 142 | `NACIONALIDADE` | CHAR(1) | sim | `'0'` |
| 143 | `NATURALIDADE` | VARCHAR2(20) | sim | — |
| 144 | `NEGATIVADO_SPC` | CHAR(1) | sim | `'N'` |
| 145 | `NOME_CONJUGE` | VARCHAR2(40) | sim | — |
| 146 | `NOME_MAE` | VARCHAR2(40) | sim | — |
| 147 | `NOME_PAI` | VARCHAR2(40) | sim | — |
| 148 | `NOME_REFERENCIA` | VARCHAR2(40) | sim | — |
| 149 | `NOME_REFERENCIA2` | VARCHAR2(40) | sim | — |
| 150 | `NOME_REFERENCIA3` | VARCHAR2(40) | sim | — |
| 151 | `NOME_REFERENCIA_COMERCIAL` | VARCHAR2(40) | sim | — |
| 152 | `NOME_REFERENCIA_COMERCIAL2` | VARCHAR2(40) | sim | — |
| 153 | `NOME_REFERENCIA_COMERCIAL3` | VARCHAR2(40) | sim | — |
| 154 | `NOME_REFERENCIA_COMERCIAL4` | VARCHAR2(40) | sim | — |
| 155 | `NOME_SOCIO1` | VARCHAR2(40) | sim | — |
| 156 | `NOME_SOCIO2` | VARCHAR2(40) | sim | — |
| 157 | `NOME_SOCIO3` | VARCHAR2(40) | sim | — |
| 158 | `NUMERO_END_COB` | VARCHAR2(20) | sim | — |
| 159 | `NUMERO_END_FAT` | VARCHAR2(20) | sim | — |
| 160 | `ORGAO_EXPEDIDOR` | VARCHAR2(10) | sim | — |
| 161 | `ORGAO_EXPEDIDOR_CONJUGE` | VARCHAR2(10) | sim | — |
| 162 | `ORGAO_EXPEDIDOR_SOCIO1` | VARCHAR2(10) | sim | — |
| 163 | `ORGAO_EXPEDIDOR_SOCIO2` | VARCHAR2(10) | sim | — |
| 164 | `ORGAO_EXPEDIDOR_SOCIO3` | VARCHAR2(10) | sim | — |
| 165 | `ORGAO_PUBLICO` | CHAR(1) | sim | `'N'` |
| 166 | `OVER_PRICE` | NUMBER(16,5) | sim | `1` |
| 167 | `PCT_COMISSAO` | NUMBER(16,5) | sim | `0.00` |
| 168 | `PCT_COMISSAO_ATACADO` | NUMBER(15,4) | sim | — |
| 169 | `PCT_COMISSAO_EXTERNO` | NUMBER(16,5) | sim | — |
| 170 | `PCT_COMISSAO_EXTERNO_ATACADO` | NUMBER(15,4) | sim | — |
| 171 | `PCT_DESCONTO_1` | NUMBER(15,2) | sim | — |
| 172 | `PCT_DESCONTO_2` | NUMBER(15,2) | sim | — |
| 173 | `PCT_DESCONTO_3` | NUMBER(15,2) | sim | — |
| 174 | `PCT_DESCONTO_4` | NUMBER(15,2) | sim | — |
| 175 | `PCT_DESCONTO_5` | NUMBER(15,2) | sim | — |
| 176 | `PCT_DESCONTO_6` | NUMBER(15,2) | sim | — |
| 177 | `PCT_DSC_ACERTO` | NUMBER(15,2) | sim | `0.00` |
| 178 | `PCT_DSC_VENDA` | NUMBER(15,2) | sim | `0.00` |
| 179 | `PESSOAID` | NUMBER(8,0) | sim | — |
| 180 | `PONTO_REFERENCIA` | VARCHAR2(200) | sim | — |
| 181 | `PONTO_REFERENCIA1` | VARCHAR2(200) | sim | — |
| 182 | `PORCENTAGEM_ICMS` | NUMBER(5,2) | sim | — |
| 183 | `PORTADOR_ID` | NUMBER(38,0) | sim | — |
| 184 | `PRACA_PAGAMENTO` | VARCHAR2(50) | sim | — |
| 185 | `PRAZO_1` | NUMBER(5,0) | sim | — |
| 186 | `PRAZO_2` | NUMBER(5,0) | sim | — |
| 187 | `PRAZO_3` | NUMBER(5,0) | sim | — |
| 188 | `PRAZO_4` | NUMBER(5,0) | sim | — |
| 189 | `PRAZO_5` | NUMBER(5,0) | sim | — |
| 190 | `PRAZO_6` | NUMBER(5,0) | sim | — |
| 191 | `PRAZO_ACUMULATIVO` | NUMBER(*,*) | sim | — |
| 192 | `QTD_VENDAS_PNEUS` | NUMBER(7,0) | sim | — |
| 193 | `RAZAO_SOCIAL` | VARCHAR2(40) | sim | — |
| 194 | `REFBAN1_AGENCIA` | VARCHAR2(10) | sim | — |
| 195 | `REFBAN1_CLIENTE_DESDE` | DATE | sim | — |
| 196 | `REFBAN1_CONCEITO` | VARCHAR2(20) | sim | — |
| 197 | `REFBAN1_CONTA` | VARCHAR2(10) | sim | — |
| 198 | `REFBAN1_CONTATO` | VARCHAR2(20) | sim | — |
| 199 | `REFBAN1_FONE` | VARCHAR2(20) | sim | — |
| 200 | `REFBAN1_NOME` | VARCHAR2(40) | sim | — |
| 201 | `REFBAN2_AGENCIA` | VARCHAR2(10) | sim | — |
| 202 | `REFBAN2_CLIENTE_DESDE` | DATE | sim | — |
| 203 | `REFBAN2_CONCEITO` | VARCHAR2(20) | sim | — |
| 204 | `REFBAN2_CONTA` | VARCHAR2(10) | sim | — |
| 205 | `REFBAN2_CONTATO` | VARCHAR2(20) | sim | — |
| 206 | `REFBAN2_FONE` | VARCHAR2(20) | sim | — |
| 207 | `REFBAN2_NOME` | VARCHAR2(40) | sim | — |
| 208 | `REFCOM1_CLIENTE_DESDE` | DATE | sim | — |
| 209 | `REFCOM1_CONCEITO` | VARCHAR2(20) | sim | — |
| 210 | `REFCOM1_CONTATO` | VARCHAR2(20) | sim | — |
| 211 | `REFCOM1_DT_MAIOR_FATURA` | DATE | sim | — |
| 212 | `REFCOM1_DT_ULTIMA_COMPRA` | DATE | sim | — |
| 213 | `REFCOM1_FORMA_PAGTO` | VARCHAR2(20) | sim | — |
| 214 | `REFCOM1_MAIOR_FATURA` | NUMBER(15,2) | sim | — |
| 215 | `REFCOM1_ULTIMA_FATURA` | NUMBER(15,2) | sim | — |
| 216 | `REFCOM2_CLIENTE_DESDE` | DATE | sim | — |
| 217 | `REFCOM2_CONCEITO` | VARCHAR2(20) | sim | — |
| 218 | `REFCOM2_CONTATO` | VARCHAR2(20) | sim | — |
| 219 | `REFCOM2_DT_MAIOR_FATURA` | DATE | sim | — |
| 220 | `REFCOM2_DT_ULTIMA_COMPRA` | DATE | sim | — |
| 221 | `REFCOM2_FORMA_PAGTO` | VARCHAR2(20) | sim | — |
| 222 | `REFCOM2_MAIOR_FATURA` | NUMBER(15,2) | sim | — |
| 223 | `REFCOM2_ULTIMA_FATURA` | NUMBER(15,2) | sim | — |
| 224 | `REFCOM3_CLIENTE_DESDE` | DATE | sim | — |
| 225 | `REFCOM3_CONCEITO` | VARCHAR2(20) | sim | — |
| 226 | `REFCOM3_CONTATO` | VARCHAR2(20) | sim | — |
| 227 | `REFCOM3_DT_MAIOR_FATURA` | DATE | sim | — |
| 228 | `REFCOM3_DT_ULTIMA_COMPRA` | DATE | sim | — |
| 229 | `REFCOM3_FORMA_PAGTO` | VARCHAR2(20) | sim | — |
| 230 | `REFCOM3_MAIOR_FATURA` | NUMBER(15,2) | sim | — |
| 231 | `REFCOM3_ULTIMA_FATURA` | NUMBER(15,2) | sim | — |
| 232 | `REFCOM4_CLIENTE_DESDE` | DATE | sim | — |
| 233 | `REFCOM4_CONCEITO` | VARCHAR2(20) | sim | — |
| 234 | `REFCOM4_CONTATO` | VARCHAR2(20) | sim | — |
| 235 | `REFCOM4_DT_MAIOR_FATURA` | DATE | sim | — |
| 236 | `REFCOM4_DT_ULTIMA_COMPRA` | DATE | sim | — |
| 237 | `REFCOM4_FORMA_PAGTO` | VARCHAR2(20) | sim | — |
| 238 | `REFCOM4_MAIOR_FATURA` | NUMBER(15,2) | sim | — |
| 239 | `REFCOM4_ULTIMA_FATURA` | NUMBER(15,2) | sim | — |
| 240 | `REGIAO_ID` | NUMBER(38,0) | sim | — |
| 241 | `RENDA_CONJUGE` | NUMBER(15,2) | sim | — |
| 242 | `RENDA_LIQUIDA` | NUMBER(15,2) | sim | — |
| 243 | `REVENDA` | CHAR(1) | sim | `'N'` |
| 244 | `ROTA_ID` | VARCHAR2(8) | sim | — |
| 245 | `SEQUENCIA_ROTA` | NUMBER(*,*) | sim | — |
| 246 | `SEXO` | CHAR(1) | sim | `'0'` |
| 247 | `SITE` | VARCHAR2(80) | sim | — |
| 248 | `SITUACAO` | VARCHAR2(25) | sim | — |
| 249 | `TABELA_PROMOCAO` | CHAR(1) | sim | `'N'` |
| 250 | `TIPOIE` | CHAR(1) | sim | — |
| 251 | `TIPO_ALIQUOTA_TARE_DF` | CHAR(1) | sim | — |
| 252 | `TIPO_CADASTRO` | CHAR(1) | sim | — |
| 253 | `TIPO_CLIENTE_ID` | NUMBER(38,0) | sim | — |
| 254 | `TIPO_FORNECEDOR_ID` | NUMBER(*,*) | sim | — |
| 255 | `TIPO_ICMS` | CHAR(1) | sim | `'0'` |
| 256 | `TIPO_OPERACAO_DEFAULT` | NUMBER(*,*) | sim | — |
| 257 | `TIPO_PESSOA` | CHAR(1) | sim | `'J'` |
| 258 | `TIPO_PRECO` | CHAR(1) | sim | — |
| 259 | `TIPO_VENDA` | NUMBER(*,*) | sim | — |
| 260 | `UF_ORGAO_EXP` | VARCHAR2(2) | sim | — |
| 261 | `USUARIO_ALTERACAO` | VARCHAR2(20) | sim | — |
| 262 | `USUARIO_ALTERACAO_OUTROS` | VARCHAR2(20) | sim | — |
| 263 | `VALIDADE_BLOQUEIO` | DATE | sim | — |
| 264 | `VENDEDOR_EXTERNO` | VARCHAR2(10) | sim | — |
| 265 | `VENDEDOR_FORNECEDOR` | VARCHAR2(40) | sim | — |
| 266 | `VENDEDOR_ID` | VARCHAR2(10) | sim | — |
| 267 | `ANOS_RESIDENCIA` | NUMBER(2,0) | sim | — |
| 268 | `BAIRRO_REFERENCIA1` | VARCHAR2(30) | sim | — |
| 269 | `BAIRRO_REFERENCIA2` | VARCHAR2(30) | sim | — |
| 270 | `BAIRRO_REFERENCIA3` | VARCHAR2(30) | sim | — |
| 271 | `CEP_REFERENCIA1` | VARCHAR2(10) | sim | — |
| 272 | `CEP_REFERENCIA2` | VARCHAR2(10) | sim | — |
| 273 | `CEP_REFERENCIA3` | VARCHAR2(10) | sim | — |
| 274 | `CIDADE_ID_REFERENCIA1` | NUMBER(38,0) | sim | — |
| 275 | `CIDADE_ID_REFERENCIA2` | NUMBER(38,0) | sim | — |
| 276 | `CIDADE_ID_REFERENCIA3` | NUMBER(38,0) | sim | — |
| 277 | `ENDERECO_REFERENCIA1` | VARCHAR2(40) | sim | — |
| 278 | `ENDERECO_REFERENCIA2` | VARCHAR2(40) | sim | — |
| 279 | `ENDERECO_REFERENCIA3` | VARCHAR2(40) | sim | — |
| 280 | `MESES_RESIDENCIA` | NUMBER(2,0) | sim | — |
| 281 | `FILIAL_TRANSFERENCIA_AUTO` | CHAR(1) | sim | — |
| 282 | `CONSUMO_IMEDIATO` | CHAR(1) | sim | — |

#### `CADASTROS1` (182 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `ACEITE` | CHAR(1) | sim | `null` |
| 2 | `ALIQUOTA_FOMENTAR` | NUMBER(15,2) | sim | — |
| 3 | `ALVARA_AUTORIZACAO_SANITARIA` | VARCHAR2(15) | sim | — |
| 4 | `ANOS_RESIDENCIA` | NUMBER(*,*) | sim | — |
| 5 | `ATUALIZACAO_ICMS` | CHAR(1) | sim | `'N'` |
| 6 | `ATUALIZADO_SEFAZ` | CHAR(1) | sim | `'N'` |
| 7 | `BAIRRO_REFERENCIA1` | VARCHAR2(30) | sim | — |
| 8 | `BAIRRO_REFERENCIA2` | VARCHAR2(30) | sim | — |
| 9 | `BAIRRO_REFERENCIA3` | VARCHAR2(30) | sim | — |
| 10 | `BENEFICIO_IMOB_IND_AGRO` | CHAR(1) | sim | — |
| 11 | `CADASTRO_ID` | VARCHAR2(18) | NÃO | — |
| 12 | `CALCULO_DESCONTO_ICMS40` | CHAR(1) | sim | `'0'` |
| 13 | `CEP_REFERENCIA1` | VARCHAR2(10) | sim | — |
| 14 | `CEP_REFERENCIA2` | VARCHAR2(10) | sim | — |
| 15 | `CEP_REFERENCIA3` | VARCHAR2(10) | sim | — |
| 16 | `CERTIFICADOPF` | VARCHAR2(20) | sim | — |
| 17 | `CFOP_MANUAL` | CHAR(1) | sim | — |
| 18 | `CIDADE_ID_REFERENCIA1` | NUMBER(*,*) | sim | — |
| 19 | `CIDADE_ID_REFERENCIA2` | NUMBER(*,*) | sim | — |
| 20 | `CIDADE_ID_REFERENCIA3` | NUMBER(*,*) | sim | — |
| 21 | `CLIENTE_OPTANTE_SIMPLES` | CHAR(1) | sim | `'N'` |
| 22 | `CLIENTE_SIMPLIFICADO` | CHAR(1) | sim | — |
| 23 | `CLIENTE_VIP` | CHAR(1) | sim | `'N'` |
| 24 | `COB_TAXA_EMI_BOL` | CHAR(1) | sim | `'N'` |
| 25 | `CODIGO_CONTABIL` | NUMBER(7,0) | sim | — |
| 26 | `CODIGO_COTEPE` | VARCHAR2(20) | sim | — |
| 27 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | NÃO | — |
| 28 | `COMPL_TRANSPORTADORA_ID` | VARCHAR2(2) | sim | — |
| 29 | `CONCEDER_DESCONTO_ISSQN` | CHAR(1) | sim | `'N'` |
| 30 | `CONCEDER_DESCONTO_PIS` | CHAR(1) | sim | `'N'` |
| 31 | `CONDICAO_CONSIGNACAO` | NUMBER(7,0) | sim | — |
| 32 | `CONDICAO_CONVENIO` | NUMBER(38,0) | sim | — |
| 33 | `CONTATO_COMPRAS` | VARCHAR2(80) | sim | — |
| 34 | `CONTATO_FINANCEIRO` | VARCHAR2(80) | sim | — |
| 35 | `CONTATO_NFE` | VARCHAR2(80) | sim | — |
| 36 | `CONTATO_VENDAS` | VARCHAR2(80) | sim | — |
| 37 | `CONTRIBUINTE` | CHAR(1) | sim | — |
| 38 | `CONVENIO_EPHARMA` | CHAR(1) | sim | — |
| 39 | `CONVENIO_FARMACIA_POPULAR` | CHAR(1) | sim | — |
| 40 | `CONVENIO_PHARMA_SYSTEM` | CHAR(1) | sim | — |
| 41 | `CONVENIO_TRNCENTRE` | CHAR(1) | sim | — |
| 42 | `DATA_HORA_ALTERACAO` | DATE | sim | — |
| 43 | `DATA_INICIO_ICMS` | DATE | sim | — |
| 44 | `DATA_VISITA` | DATE | sim | — |
| 45 | `DDD_REFBAN1` | VARCHAR2(4) | sim | — |
| 46 | `DDD_REFBAN2` | VARCHAR2(4) | sim | — |
| 47 | `DDD_REFCOM1` | VARCHAR2(4) | sim | — |
| 48 | `DDD_REFCOM2` | VARCHAR2(4) | sim | — |
| 49 | `DDD_REFCOM3` | VARCHAR2(4) | sim | — |
| 50 | `DDD_REFCOM4` | VARCHAR2(4) | sim | — |
| 51 | `DDD_REFPES1` | VARCHAR2(4) | sim | — |
| 52 | `DDD_REFPES2` | VARCHAR2(4) | sim | — |
| 53 | `DDD_REFPES3` | VARCHAR2(4) | sim | — |
| 54 | `DESTACAR_IPI` | CHAR(1) | sim | `'S'` |
| 55 | `DIAS_PRAZO_MEDIO` | NUMBER(8,0) | sim | — |
| 56 | `DIA_VENC_BOLETAS_DUPLICATAS` | NUMBER(2,0) | sim | — |
| 57 | `DIRETORIO_ENVIO` | VARCHAR2(200) | sim | — |
| 58 | `DIRETORIO_RETORNO` | VARCHAR2(200) | sim | — |
| 59 | `DT_FECHAMENTO_CONVENIO` | DATE | sim | — |
| 60 | `DT_VENCTO_ALVARA` | DATE | sim | — |
| 61 | `ECOMMERCE` | CHAR(1) | sim | — |
| 62 | `EMAIL_COMPRAS` | VARCHAR2(80) | sim | — |
| 63 | `EMAIL_FINANCEIRO` | VARCHAR2(80) | sim | — |
| 64 | `EMAIL_VENDAS` | VARCHAR2(80) | sim | — |
| 65 | `EMPRESA_ALTERACAO` | VARCHAR2(18) | sim | — |
| 66 | `ENDERECO_REFERENCIA1` | VARCHAR2(40) | sim | — |
| 67 | `ENDERECO_REFERENCIA2` | VARCHAR2(40) | sim | — |
| 68 | `ENDERECO_REFERENCIA3` | VARCHAR2(40) | sim | — |
| 69 | `ESTABELECIMENTO_COMERCIAL` | VARCHAR2(100) | sim | — |
| 70 | `FIDELIZADO` | CHAR(1) | sim | — |
| 71 | `FONE_CELULAR` | VARCHAR2(15) | sim | — |
| 72 | `FRETE_PRIM_PARCELA` | CHAR(1) | sim | — |
| 73 | `GRUPO_TRIBUTARIO_ID` | NUMBER(*,*) | sim | — |
| 74 | `IMP_BEM_NOTA` | CHAR(1) | sim | `'N'` |
| 75 | `INSCRICAO_SUFRAMA` | VARCHAR2(9) | sim | — |
| 76 | `INSC_MUNICIPAL` | VARCHAR2(20) | sim | — |
| 77 | `ISS_RETIDO` | CHAR(1) | sim | — |
| 78 | `LATITUDE` | VARCHAR2(25) | sim | — |
| 79 | `LOCALDESPACHO` | VARCHAR2(60) | sim | — |
| 80 | `LOCALEMBARQUE` | VARCHAR2(60) | sim | — |
| 81 | `LONGITUDE` | VARCHAR2(25) | sim | — |
| 82 | `MENSAGEM_FOMENTAR` | VARCHAR2(80) | sim | — |
| 83 | `MENSAGEM_NOTA1` | VARCHAR2(400) | sim | — |
| 84 | `MENSAGEM_NOTA2` | VARCHAR2(40) | sim | — |
| 85 | `MENS_TARE` | VARCHAR2(40) | sim | — |
| 86 | `MESES_RESIDENCIA` | NUMBER(*,*) | sim | — |
| 87 | `NATUREZA_VALOR_RETIDO` | NUMBER(*,*) | sim | `-1` |
| 88 | `NOVA_PARC_RETENCAO_FINANC` | CHAR(1) | sim | — |
| 89 | `ORGAO_PUBLICO_FEDERAL` | CHAR(1) | sim | — |
| 90 | `OS_EXIGE_LAUDO` | CHAR(1) | sim | — |
| 91 | `PAIS_FAT_ID` | NUMBER(*,*) | sim | — |
| 92 | `PASSIVEL_CRM` | CHAR(1) | sim | `'N'` |
| 93 | `PCT_DESCONTO_VENDA` | NUMBER(18,3) | sim | — |
| 94 | `PERMITIR_VENDA_CONVENIADO` | CHAR(1) | sim | `'S'` |
| 95 | `PER_EMPR_VASILHAME` | CHAR(1) | sim | — |
| 96 | `RAZAO_SOCIAL_NF` | VARCHAR2(80) | sim | — |
| 97 | `REDUCAO_ALIQUOTA_ICMS` | CHAR(1) | sim | — |
| 98 | `REDUZ_PROD_INTEG_CLI_REVE` | CHAR(1) | sim | — |
| 99 | `REFCOM1_LIMITE_CREDITO` | NUMBER(15,2) | sim | — |
| 100 | `REFCOM2_LIMITE_CREDITO` | NUMBER(15,2) | sim | — |
| 101 | `REFCOM3_LIMITE_CREDITO` | NUMBER(15,2) | sim | — |
| 102 | `REFCOM4_LIMITE_CREDITO` | NUMBER(15,2) | sim | — |
| 103 | `RELCLIENTE_VENDEDOR_CAD_CLI` | CHAR(1) | sim | `'S'` |
| 104 | `SEGUIMENTO` | VARCHAR2(25) | sim | — |
| 105 | `SEGURADORA` | CHAR(1) | sim | `'N'` |
| 106 | `SENHA` | VARCHAR2(10) | sim | — |
| 107 | `SISTEMA` | VARCHAR2(10) | sim | — |
| 108 | `TIPO_FRETE` | CHAR(1) | sim | `'1'` |
| 109 | `TOLERANCIA_ATRASO` | NUMBER(38,0) | sim | — |
| 110 | `TRANSPORTADORA_ID` | VARCHAR2(18) | sim | — |
| 111 | `UFSAIDAPAIS` | VARCHAR2(2) | sim | — |
| 112 | `USA_DESPESAS_PADRAO` | CHAR(1) | sim | `'N'` |
| 113 | `USUARIO_ALTERACAO` | VARCHAR2(20) | sim | — |
| 114 | `USUARIO_ECOMMERCE` | VARCHAR2(20) | sim | — |
| 115 | `UTILIZA_B2B` | CHAR(1) | sim | — |
| 116 | `UTILIZA_PRAZO_PAGAMENTO` | CHAR(1) | sim | `'N'` |
| 117 | `VENCTO_PARC_RETENCAO_FINANC` | NUMBER(2,0) | sim | — |
| 118 | `VLR_MINIMO_PED_COMPRA` | NUMBER(15,2) | sim | — |
| 119 | `VMC` | CHAR(1) | sim | — |
| 120 | `VMS` | CHAR(1) | sim | — |
| 121 | `ZONA_FRANCA_MANAUS` | CHAR(1) | sim | `'N'` |
| 122 | `DIAS_VENCIMENTO_CORRIDOS` | CHAR(1) | sim | `'N'` |
| 123 | `ICMS_FRETE_TARE` | CHAR(1) | sim | — |
| 124 | `ORIGEM` | VARCHAR2(20) | sim | — |
| 125 | `RETER_ICMS_FRETE_TRANSP` | CHAR(1) | sim | — |
| 126 | `REVISADO` | CHAR(1) | sim | — |
| 127 | `TARE_TRANSPORTADOR` | VARCHAR2(20) | sim | — |
| 128 | `TIPO_DOCUMENTO_FISCAL` | CHAR(1) | sim | — |
| 129 | `TRANSP_PAGA_ICMS_FRETE` | CHAR(1) | sim | — |
| 130 | `AGREGAR_IPI_BASE` | CHAR(1) | sim | — |
| 131 | `EMITIR_CUPONS_CONVENIADO` | CHAR(1) | sim | — |
| 132 | `CADASTRO_ID_COT` | VARCHAR2(18) | sim | — |
| 133 | `COMPL_CADASTRO_COT` | VARCHAR2(2) | sim | — |
| 134 | `DESTINATARIO_COT` | CHAR(1) | sim | — |
| 135 | `REMETENTE_COT` | CHAR(1) | sim | — |
| 136 | `DIA_ACERTO` | NUMBER(*,*) | sim | — |
| 137 | `PERMITE_VENDA_CONSIGNACAO` | CHAR(1) | sim | — |
| 138 | `TIPO_ACERTO` | NUMBER(*,*) | sim | — |
| 139 | `CONVENIO_FUNCIONALCARD` | CHAR(1) | sim | `null` |
| 140 | `PCT_ISSQN_RET` | NUMBER(18,3) | sim | — |
| 141 | `TRANSP_DESTACA_ICMS_CT` | CHAR(1) | sim | — |
| 142 | `TRANSP_EMITE_CT` | CHAR(1) | sim | — |
| 143 | `DIAS_PARCELAS` | VARCHAR2(100) | sim | — |
| 144 | `PERMITE_VINCULO_CONF` | CHAR(1) | sim | — |
| 145 | `ATUALIZAR_ANDROID` | CHAR(1) | sim | — |
| 146 | `CONTATO_COMPLAINT` | VARCHAR2(80) | sim | — |
| 147 | `EMAIL_COMPLAINT` | VARCHAR2(80) | sim | — |
| 148 | `SEGMENTO_ID` | NUMBER(*,*) | sim | — |
| 149 | `RETENCAO_FEDERAL_ID` | NUMBER(*,*) | sim | — |
| 150 | `CONSUMO_IMEDIATO` | CHAR(1) | sim | — |
| 151 | `CHAVE_PIX` | VARCHAR2(200) | sim | — |
| 152 | `DIGITO_AGENCIA` | VARCHAR2(2) | sim | — |
| 153 | `DIGITO_CONTA` | VARCHAR2(2) | sim | — |
| 154 | `NUMERO_AGENCIA` | NUMBER(*,*) | sim | — |
| 155 | `NUMERO_BANCO` | VARCHAR2(3) | sim | — |
| 156 | `NUMERO_CONTA` | NUMBER(*,*) | sim | — |
| 157 | `TIPO_CHAVE_PIX` | VARCHAR2(20) | sim | — |
| 158 | `ID_AGRORECEITA` | NUMBER(*,*) | sim | — |
| 159 | `PCT_DESCONTO_1` | NUMBER(15,2) | sim | `0` |
| 160 | `PCT_DESCONTO_10` | NUMBER(15,2) | sim | `0` |
| 161 | `PCT_DESCONTO_11` | NUMBER(15,2) | sim | `0` |
| 162 | `PCT_DESCONTO_12` | NUMBER(15,2) | sim | `0` |
| 163 | `PCT_DESCONTO_2` | NUMBER(15,2) | sim | `0` |
| 164 | `PCT_DESCONTO_3` | NUMBER(15,2) | sim | `0` |
| 165 | `PCT_DESCONTO_4` | NUMBER(15,2) | sim | `0` |
| 166 | `PCT_DESCONTO_5` | NUMBER(15,2) | sim | `0` |
| 167 | `PCT_DESCONTO_6` | NUMBER(15,2) | sim | `0` |
| 168 | `PCT_DESCONTO_7` | NUMBER(15,2) | sim | `0` |
| 169 | `PCT_DESCONTO_8` | NUMBER(15,2) | sim | `0` |
| 170 | `PCT_DESCONTO_9` | NUMBER(15,2) | sim | `0` |
| 171 | `PRAZO_1` | NUMBER(5,0) | sim | `0` |
| 172 | `PRAZO_10` | NUMBER(5,0) | sim | `0` |
| 173 | `PRAZO_11` | NUMBER(5,0) | sim | `0` |
| 174 | `PRAZO_12` | NUMBER(5,0) | sim | `0` |
| 175 | `PRAZO_2` | NUMBER(5,0) | sim | `0` |
| 176 | `PRAZO_3` | NUMBER(5,0) | sim | `0` |
| 177 | `PRAZO_4` | NUMBER(5,0) | sim | `0` |
| 178 | `PRAZO_5` | NUMBER(5,0) | sim | `0` |
| 179 | `PRAZO_6` | NUMBER(5,0) | sim | `0` |
| 180 | `PRAZO_7` | NUMBER(5,0) | sim | `0` |
| 181 | `PRAZO_8` | NUMBER(5,0) | sim | `0` |
| 182 | `PRAZO_9` | NUMBER(5,0) | sim | `0` |

#### `CADASTROS_COMPL` (6 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `CADASTRO_ID` | VARCHAR2(18) | NÃO | — |
| 2 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | NÃO | — |
| 3 | `DATA_HORA_ALTERACAO` | DATE | sim | — |
| 4 | `DT_ULT_COMPRA` | DATE | sim | — |
| 5 | `EMPRESA_ALTERACAO` | VARCHAR2(18) | sim | — |
| 6 | `USUARIO_ALTERACAO` | VARCHAR2(20) | sim | — |

#### `CADASTROS_EMPRESAS` (9 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `CADASTRO_ID` | VARCHAR2(18) | NÃO | — |
| 2 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | NÃO | — |
| 3 | `EMPRESA_ID` | VARCHAR2(18) | NÃO | — |
| 4 | `SITUACAO_ESPECIAL_ID` | NUMBER(*,*) | sim | — |
| 5 | `SITUACAO_ESPECIAL_IPI_ID` | NUMBER(*,*) | sim | — |
| 6 | `SITUACAO_ESPECIAL_ISSQN` | NUMBER(*,*) | sim | — |
| 7 | `SITUACAO_ESPECIAL_PIS_ID` | NUMBER(*,*) | sim | — |
| 8 | `TABELA_ID` | NUMBER(*,*) | sim | — |
| 9 | `COD_PLANO_CONTAS` | VARCHAR2(20) | sim | — |

#### `CADASTROS_HIST` (5 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `ALTERACAO` | DATE | NÃO | — |
| 2 | `CADASTRO_ID` | VARCHAR2(18) | NÃO | — |
| 3 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | NÃO | — |
| 4 | `DESCRICAO_CAMPO` | VARCHAR2(30) | NÃO | — |
| 5 | `VALOR_CAMPO` | VARCHAR2(200) | sim | — |

#### `UTILIZACOES_CADASTROS` (3 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `CADASTRO_ID` | VARCHAR2(18) | NÃO | — |
| 2 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | NÃO | — |
| 3 | `UTILIZACAO_ID` | NUMBER(7,0) | NÃO | — |

#### `UTILIZACOES` (2 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `DESCRICAO` | VARCHAR2(40) | sim | — |
| 2 | `UTILIZACAO_ID` | NUMBER(7,0) | NÃO | — |

### Produtos e Serviços (`PRODUTOS`)

#### `PRODUTOS` (442 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `ALIQUOTA_ICMS_EXT` | NUMBER(15,2) | sim | `0.00` |
| 2 | `ALIQUOTA_ICMS_IMOBILIZADO` | NUMBER(4,2) | sim | — |
| 3 | `ALIQUOTA_ICMS_INT` | NUMBER(15,2) | sim | `0.00` |
| 4 | `ALIQUOTA_ICMS_RED` | NUMBER(15,2) | sim | `0.00` |
| 5 | `ALIQUOTA_ICMS_RED_EXT` | NUMBER(15,2) | sim | `0.00` |
| 6 | `ALIQUOTA_ICMS_RED_EXT_CONS` | NUMBER(15,2) | sim | — |
| 7 | `ALIQUOTA_REDUCAO_ISSQN` | NUMBER(5,3) | sim | — |
| 8 | `ALIQ_COFINS` | NUMBER(15,2) | sim | — |
| 9 | `ALIQ_INF_DIFERENCIAL` | NUMBER(*,*) | sim | — |
| 10 | `ALIQ_PIS` | NUMBER(15,2) | sim | — |
| 11 | `ALTERA_REYDROGAS` | CHAR(1) | sim | `'S'` |
| 12 | `ALTURA` | NUMBER(15,4) | sim | — |
| 13 | `ARQUIVO_DNF` | CHAR(1) | sim | `'N'` |
| 14 | `ATIVO` | CHAR(1) | sim | `'S'` |
| 15 | `BASECALCULOCREDITO` | NUMBER(*,*) | sim | — |
| 16 | `BENEFICIO_ALIQ_ICMS` | NUMBER(4,2) | sim | — |
| 17 | `BLOQUEAR_ORGAO_PUBLICO` | CHAR(1) | sim | `'N'` |
| 18 | `BLOQUEAR_VENDA` | CHAR(1) | sim | `'N'` |
| 19 | `BREVE_DESCRICAO` | VARCHAR2(40) | sim | — |
| 20 | `BRINDE` | CHAR(1) | sim | `'N'` |
| 21 | `CADASTRAR_PRODUTOS_BENS` | CHAR(1) | sim | — |
| 22 | `CALCULAR_ST_PRECO_MAXIMO` | CHAR(1) | sim | `'N'` |
| 23 | `CALCULO_DESCONTO_ICMS40` | CHAR(1) | sim | `'0'` |
| 24 | `CARBOIDRATOS` | NUMBER(15,2) | sim | — |
| 25 | `CLASSE_FISCAL` | NUMBER(38,0) | sim | `null` |
| 26 | `CLASSE_FISCAL_CONSUMIDOR` | NUMBER(38,0) | sim | `0` |
| 27 | `CLASSE_FISCAL_ENTRADA` | NUMBER(38,0) | sim | `-1` |
| 28 | `CLASSE_FISCAL_INTERESTADUAL` | NUMBER(38,0) | sim | `0` |
| 29 | `CLASSE_FISCAL_INTER_CONSUMIDOR` | NUMBER(2,0) | sim | `0` |
| 30 | `CLASSE_FISCAL_ORGAO_PUBLICO` | NUMBER(2,0) | sim | — |
| 31 | `CLISTSERV` | VARCHAR2(7) | sim | — |
| 32 | `CODIGO_ABC_FARMA` | NUMBER(*,*) | sim | — |
| 33 | `CODIGO_ANVISA` | VARCHAR2(20) | sim | — |
| 34 | `CODIGO_BARRA` | VARCHAR2(15) | sim | — |
| 35 | `CODIGO_COMBUSTIVEL` | NUMBER(*,*) | sim | — |
| 36 | `CODIGO_DCB` | VARCHAR2(10) | sim | — |
| 37 | `CODIGO_ESPECIE` | VARCHAR2(2) | sim | — |
| 38 | `CODIGO_FABRICA` | VARCHAR2(22) | sim | — |
| 39 | `CODIGO_FISCAL` | VARCHAR2(15) | sim | — |
| 40 | `CODIGO_FISCAL_ORGAO_PUBLICO` | VARCHAR2(15) | sim | — |
| 41 | `CODIGO_GTIN` | VARCHAR2(20) | sim | — |
| 42 | `CODIGO_MEDIDA` | VARCHAR2(2) | sim | — |
| 43 | `CODIGO_MS` | VARCHAR2(20) | sim | — |
| 44 | `CODIGO_NATUREZA_PROD_PIS` | VARCHAR2(8) | sim | — |
| 45 | `CODIGO_ORIGEM` | CHAR(1) | sim | `0` |
| 46 | `CODIGO_ORIGINAL` | VARCHAR2(30) | sim | — |
| 47 | `CODIGO_SELFCOLOR` | NUMBER(*,*) | sim | — |
| 48 | `CODIGO_UNITEX` | NUMBER(*,*) | sim | — |
| 49 | `COD_BASE_SELFCOLOR` | NUMBER(*,*) | sim | — |
| 50 | `COD_COR_SELFCOLOR` | NUMBER(*,*) | sim | — |
| 51 | `COD_EMB_SELFCOLOR` | NUMBER(*,*) | sim | — |
| 52 | `COD_VASILHAME` | NUMBER(38,0) | sim | — |
| 53 | `COMISSAO_PRAZO` | NUMBER(15,4) | sim | `0` |
| 54 | `COMISSAO_PRAZO_ATACADO` | NUMBER(15,4) | sim | — |
| 55 | `COMISSAO_PRAZO_EXTERNO` | NUMBER(15,4) | sim | — |
| 56 | `COMISSAO_PRAZO_EXT_ATACADO` | NUMBER(15,4) | sim | — |
| 57 | `COMISSAO_PROMOCAO` | NUMBER(15,4) | sim | — |
| 58 | `COMISSAO_PROM_ATACADO` | NUMBER(15,4) | sim | — |
| 59 | `COMISSAO_PROM_EXTERNO` | NUMBER(15,4) | sim | — |
| 60 | `COMISSAO_PROM_EXTERNO_ATACADO` | NUMBER(15,4) | sim | — |
| 61 | `COMISSAO_VISTA` | NUMBER(15,4) | sim | `0` |
| 62 | `COMISSAO_VISTA_ATACADO` | NUMBER(15,4) | sim | — |
| 63 | `COMISSAO_VISTA_EXTERNO` | NUMBER(15,4) | sim | — |
| 64 | `COMISSAO_VISTA_EXT_ATACADO` | NUMBER(15,4) | sim | — |
| 65 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | sim | — |
| 66 | `COMPL_FORNECEDOR_ID` | VARCHAR2(2) | sim | — |
| 67 | `COMPL_SEGURADORA_ID` | CHAR(1) | sim | — |
| 68 | `CONCECER_MICRO_EMPRESA` | CHAR(1) | sim | `'S'` |
| 69 | `CONCEDE_DESCONTO` | CHAR(1) | sim | — |
| 70 | `CONCENTRACAO` | VARCHAR2(20) | sim | — |
| 71 | `CONSIDERAR_VLR_PROJETO` | CHAR(1) | sim | `'S'` |
| 72 | `CONSIDERA_IPI_VENDA` | CHAR(1) | sim | `'N'` |
| 73 | `CONTROLE_LOTE` | CHAR(1) | sim | `'N'` |
| 74 | `CONTROLE_SNGPC` | CHAR(1) | sim | `'N'` |
| 75 | `COR_ID` | VARCHAR2(6) | sim | — |
| 76 | `CSOSN_CLIENTE_SIMPLES` | NUMBER(38,0) | sim | — |
| 77 | `CSOSN_EST_CONSUMIDOR` | NUMBER(38,0) | sim | — |
| 78 | `CSOSN_EST_REVENDA` | NUMBER(38,0) | sim | — |
| 79 | `CSOSN_INT_CONSUMIDOR` | NUMBER(38,0) | sim | — |
| 80 | `CSOSN_INT_REVENDA` | NUMBER(38,0) | sim | — |
| 81 | `CSOSN_RECEITA_SUPERADA` | NUMBER(38,0) | sim | — |
| 82 | `CST_IPI_ENTRADA` | VARCHAR2(15) | sim | — |
| 83 | `CST_IPI_NT` | VARCHAR2(15) | sim | — |
| 84 | `CST_IPI_SAIDA` | VARCHAR2(15) | sim | — |
| 85 | `CST_IPI_SUSP_ENT` | VARCHAR2(15) | sim | — |
| 86 | `CST_IPI_SUSP_SAI` | VARCHAR2(15) | sim | — |
| 87 | `CUSTO_COMPRA` | NUMBER(18,5) | sim | `0.00` |
| 88 | `CUSTO_COMPRA_ANTERIOR` | NUMBER(18,5) | sim | — |
| 89 | `CUSTO_COMPRA_DOLAR` | NUMBER(18,5) | sim | — |
| 90 | `CUSTO_FORNECEDOR` | NUMBER(18,5) | sim | — |
| 91 | `CUSTO_FORNECEDOR_ATACADO` | NUMBER(18,5) | sim | — |
| 92 | `CUSTO_MEDIO` | NUMBER(18,5) | sim | `0.00` |
| 93 | `CUSTO_MEDIO_DOLAR` | NUMBER(18,5) | sim | — |
| 94 | `CUSTO_MEDIO_MERCADO` | NUMBER(18,5) | sim | — |
| 95 | `CUSTO_MERCADO` | NUMBER(18,5) | sim | `0.00` |
| 96 | `CUSTO_MERCADO_DOLAR` | NUMBER(18,5) | sim | — |
| 97 | `CUSTO_VENDA` | NUMBER(18,5) | sim | `0.00` |
| 98 | `CUSTO_VENDA_ATACADO` | NUMBER(18,5) | sim | — |
| 99 | `CUSTO_VENDA_ATACADO_INTERNET` | NUMBER(17,2) | sim | `0.00` |
| 100 | `CUSTO_VENDA_INTERNET` | NUMBER(17,2) | sim | `0.00` |
| 101 | `CUSTO_VENDA_KIT` | NUMBER(18,5) | sim | — |
| 102 | `CUSTO_VENDA_KIT_ATACADO` | NUMBER(18,5) | sim | — |
| 103 | `DADOS_ADICIONAIS_DANFE` | VARCHAR2(400) | sim | — |
| 104 | `DATA_ATUAL` | DATE | sim | — |
| 105 | `DATA_HORA_ALTERACAO` | DATE | sim | `SYSDATE` |
| 106 | `DATA_HORA_ALTERACAO_PRECO` | DATE | sim | `NULL` |
| 107 | `DATA_HORA_ALTERACAO_PROMOCAO` | DATE | sim | — |
| 108 | `DATA_MS` | DATE | sim | — |
| 109 | `DESCONTINUADO` | CHAR(1) | sim | `'N'` |
| 110 | `DESCONTO_COMBINADA` | NUMBER(*,*) | sim | — |
| 111 | `DESCRICAO_ECOMMERCE` | VARCHAR2(4000) | sim | — |
| 112 | `DESCRICAO_LICITACAO` | VARCHAR2(2000) | sim | — |
| 113 | `DESCRICAO_LISTA_PRECOS` | VARCHAR2(100) | sim | — |
| 114 | `DESCRICAO_NOTA` | VARCHAR2(2000) | sim | — |
| 115 | `DESCRICAO_ORGAO_PUBLICO` | VARCHAR2(100) | sim | — |
| 116 | `DESTAQUE` | CHAR(1) | sim | — |
| 117 | `DIVISOR_EMBALAGEM` | NUMBER(*,*) | sim | — |
| 118 | `DIVISOR_METRO_CUBICO` | NUMBER(12,5) | sim | `1` |
| 119 | `DIVISOR_METRO_LINEAR` | NUMBER(13,5) | sim | `1` |
| 120 | `DTFINAL_COMBINADA` | DATE | sim | — |
| 121 | `DTINICIO_COMBINADA` | DATE | sim | — |
| 122 | `DT_CADASTRO` | DATE | sim | `SYSDATE` |
| 123 | `DT_CUSTO_COMPRA` | DATE | sim | — |
| 124 | `DT_CUSTO_FORNECEDOR` | DATE | sim | — |
| 125 | `DT_CUSTO_FORNECEDOR_ATACADO` | DATE | sim | — |
| 126 | `DT_CUSTO_MEDIO` | DATE | sim | — |
| 127 | `DT_CUSTO_MEDIO_MERCADO` | DATE | sim | — |
| 128 | `DT_CUSTO_MERCADO` | DATE | sim | — |
| 129 | `DT_CUSTO_VENDA` | DATE | sim | — |
| 130 | `DT_CUSTO_VENDA_ATACADO` | DATE | sim | — |
| 131 | `DT_CUSTO_VENDA_KIT` | DATE | sim | — |
| 132 | `DT_CUSTO_VENDA_KIT_ATACADO` | DATE | sim | — |
| 133 | `DT_FINAL_PROMOCAO` | DATE | sim | — |
| 134 | `DT_FINAL_PROMOCAO_ATACADO` | DATE | sim | — |
| 135 | `DT_INICIO_PROMOCAO` | DATE | sim | — |
| 136 | `DT_INICIO_PROMOCAO_ATACADO` | DATE | sim | — |
| 137 | `DT_PRECO_DOLAR` | DATE | sim | — |
| 138 | `ECOMMERCE` | CHAR(1) | sim | — |
| 139 | `EDITAR_QTD_PDV` | CHAR(1) | sim | — |
| 140 | `EMB_FRACIONADA_OLD` | NUMBER(38,0) | sim | `1` |
| 141 | `EMITE_ETIQUETAS_ENTRADAS` | CHAR(1) | sim | `'S'` |
| 142 | `EMPRESA_ALTERACAO` | VARCHAR2(18) | sim | — |
| 143 | `EMPRESA_ALTERACAO_PRECO` | VARCHAR2(18) | sim | `NULL` |
| 144 | `EMPRESA_ALTERACAO_PROMOCAO` | VARCHAR2(18) | sim | — |
| 145 | `ENDERECO_ESTOQUE` | VARCHAR2(20) | sim | — |
| 146 | `ENDERECO_FOTO` | VARCHAR2(800) | sim | — |
| 147 | `ENQUADRAMENTO_IPI` | CHAR(3) | sim | — |
| 148 | `ENTORPECENTE` | CHAR(1) | sim | `'N'` |
| 149 | `ENVIAR_MOBILE` | CHAR(1) | sim | `'S'` |
| 150 | `EPHARMA` | CHAR(1) | sim | `'N'` |
| 151 | `ESTOQUE_PRODUTO_FILHO` | CHAR(1) | sim | — |
| 152 | `ETIQUETA_ID` | VARCHAR2(20) | sim | — |
| 153 | `EXIBIR_SUGESTAO_COMPRAS` | CHAR(1) | sim | — |
| 154 | `EXIGE_DADOS_PACIENTE` | CHAR(1) | sim | — |
| 155 | `EXIGIR_SERIAL_NUMBER` | CHAR(1) | sim | `'N'` |
| 156 | `EXP_PV_ESTADUAL` | VARCHAR2(30) | sim | — |
| 157 | `EXP_PV_INTERESTADUAL` | VARCHAR2(30) | sim | — |
| 158 | `EX_IPI` | CHAR(3) | sim | — |
| 159 | `FABRICACAO_PROPRIA` | VARCHAR2(1) | sim | `'N'` |
| 160 | `FABRICANTE_ID` | VARCHAR2(18) | sim | — |
| 161 | `FAMILIA_ID` | NUMBER(*,*) | sim | — |
| 162 | `FARMACIA_POPULAR` | CHAR(1) | sim | `'N'` |
| 163 | `FATOR_CONVERSAO_SELFCOLOR` | NUMBER(18,5) | sim | `0` |
| 164 | `FATOR_MUTIPLICACAO` | NUMBER(*,*) | sim | `1` |
| 165 | `FC_COFINS` | NUMBER(18,5) | sim | — |
| 166 | `FC_DESCONTO_COMPRA` | NUMBER(18,5) | sim | — |
| 167 | `FC_EMBALAGEM` | NUMBER(18,5) | sim | — |
| 168 | `FC_FRETE` | NUMBER(18,5) | sim | — |
| 169 | `FC_ICMS_CREDITO` | NUMBER(18,5) | sim | — |
| 170 | `FC_IPI` | NUMBER(18,5) | sim | — |
| 171 | `FC_IPI_CREDITO` | NUMBER(18,5) | sim | — |
| 172 | `FC_OUTRAS_DESPESAS` | NUMBER(18,5) | sim | — |
| 173 | `FC_PERC_COFINS` | NUMBER(7,3) | sim | — |
| 174 | `FC_PERC_PIS` | NUMBER(7,3) | sim | — |
| 175 | `FC_PIS` | NUMBER(18,5) | sim | — |
| 176 | `FC_SEGURO` | NUMBER(18,5) | sim | — |
| 177 | `FC_SUBST_TRIBUTARIA` | NUMBER(18,5) | sim | — |
| 178 | `FC_VALOR_COMPRA` | NUMBER(18,5) | sim | — |
| 179 | `FC_VLR_DESC_FINANCEIRO` | NUMBER(15,2) | sim | — |
| 180 | `FIBRA_ALIMENTAR` | NUMBER(15,2) | sim | — |
| 181 | `FORMAR_PRECO_SEGURO` | NUMBER(38,0) | sim | — |
| 182 | `FORNECEDOR_ID` | VARCHAR2(18) | sim | — |
| 183 | `FUNCIONALCARD` | CHAR(1) | sim | `'N'` |
| 184 | `GARANTIA` | NUMBER(2,0) | sim | — |
| 185 | `GENERO_ITEM` | VARCHAR2(3) | sim | — |
| 186 | `GORDURAS_SATURADAS` | NUMBER(15,2) | sim | — |
| 187 | `GORDURAS_TOTAIS` | NUMBER(15,2) | sim | — |
| 188 | `GORDURAS_TRANS` | NUMBER(15,2) | sim | — |
| 189 | `GRADE_ID` | VARCHAR2(10) | sim | — |
| 190 | `GRUPO_ID` | VARCHAR2(8) | sim | — |
| 191 | `GRUPO_PIS_ID` | NUMBER(*,*) | sim | — |
| 192 | `IAT` | CHAR(1) | sim | `'A'` |
| 193 | `IMPRIMELISTASEPARACAO` | CHAR(1) | sim | — |
| 194 | `IMP_FABRIC_DESC_CUPOM` | CHAR(1) | sim | — |
| 195 | `INCIDE_COMISSAO` | CHAR(1) | sim | `'S'` |
| 196 | `INCIDE_ICMS_ESPECIAL` | CHAR(1) | sim | — |
| 197 | `INDICADORORIGEMCREDITO` | NUMBER(*,*) | sim | — |
| 198 | `IND_ALIQ_DIFERENCIAL` | NUMBER(*,*) | sim | — |
| 199 | `ISENTO_ISSQN` | CHAR(1) | sim | — |
| 200 | `KIT_ANALITICO_LISTA_SEPARACAO` | CHAR(1) | sim | — |
| 201 | `LARGURA` | NUMBER(15,4) | sim | — |
| 202 | `LINHA_ID` | CHAR(6) | sim | — |
| 203 | `LOCAL_RETIRADA` | CHAR(1) | sim | — |
| 204 | `MARCA_ID` | NUMBER(6,0) | sim | — |
| 205 | `MARKUP` | NUMBER(15,2) | sim | — |
| 206 | `MARKUP_ATACADO` | NUMBER(15,2) | sim | — |
| 207 | `MARK_UP_PRAZO` | NUMBER(16,5) | sim | `1` |
| 208 | `MARK_UP_VISTA` | NUMBER(16,5) | sim | `1` |
| 209 | `MEDICAMENTO_DERIVADO` | CHAR(1) | sim | — |
| 210 | `METRO_QUADRADO` | NUMBER(16,3) | sim | — |
| 211 | `NATUREZA_CREDITO_PIS_COFINS` | NUMBER(*,*) | sim | `-1` |
| 212 | `NATUREZA_PRODUTO` | CHAR(1) | sim | `'T'` |
| 213 | `NCM` | VARCHAR2(20) | sim | — |
| 214 | `NOME_ECOMMERCE` | VARCHAR2(100) | sim | — |
| 215 | `NOME_FRACIONADO` | VARCHAR2(100) | sim | — |
| 216 | `NOME_GENERICO` | VARCHAR2(100) | sim | — |
| 217 | `NOME_PRODUTO` | VARCHAR2(100) | sim | — |
| 218 | `ORDEM_EMISSAO` | NUMBER(2,0) | sim | — |
| 219 | `PAUTA` | NUMBER(15,2) | sim | — |
| 220 | `PBM_ORIZON` | CHAR(1) | sim | — |
| 221 | `PCT_CARBOIDRATOS` | NUMBER(15,2) | sim | — |
| 222 | `PCT_FIBRA_ALIMENTAR` | NUMBER(15,2) | sim | — |
| 223 | `PCT_GORDURAS_SATURADAS` | NUMBER(15,2) | sim | — |
| 224 | `PCT_GORDURAS_TOTAIS` | NUMBER(15,2) | sim | — |
| 225 | `PCT_GORDURAS_TRANS` | NUMBER(15,2) | sim | — |
| 226 | `PCT_PROTEINAS` | NUMBER(15,2) | sim | — |
| 227 | `PCT_SODIO` | NUMBER(15,2) | sim | — |
| 228 | `PCT_VALOR_ENERGETICO` | NUMBER(15,2) | sim | — |
| 229 | `PERCENTUAL_DESC_MAX` | NUMBER(18,5) | sim | `0` |
| 230 | `PERCENTUAL_DESC_MAX_ATACADO` | NUMBER(18,5) | sim | — |
| 231 | `PERCENTUAL_DESC_MAX_KIT` | NUMBER(18,5) | sim | — |
| 232 | `PERCENTUAL_DESC_MAX_KIT_ATAC` | NUMBER(18,5) | sim | — |
| 233 | `PERCENTUAL_IPI` | NUMBER(15,2) | sim | `0.00` |
| 234 | `PERCENTUAL_SEGURO` | NUMBER(18,5) | sim | — |
| 235 | `PERC_COFINS` | NUMBER(18,5) | sim | — |
| 236 | `PERC_COMISSAO` | NUMBER(15,4) | sim | — |
| 237 | `PERC_COMISSAO_ATACADO` | NUMBER(15,4) | sim | — |
| 238 | `PERC_COMISSAO_KIT` | NUMBER(15,4) | sim | — |
| 239 | `PERC_COMISSAO_KITATACADO` | NUMBER(15,4) | sim | — |
| 240 | `PERC_CONTRIBUICAO_SOCIAL` | NUMBER(7,3) | sim | — |
| 241 | `PERC_CPFM` | NUMBER(7,3) | sim | — |
| 242 | `PERC_CUSTO_FIXO` | NUMBER(7,3) | sim | — |
| 243 | `PERC_CUSTO_FIXO_ATACADO` | NUMBER(7,3) | sim | — |
| 244 | `PERC_CUSTO_FIXO_KIT` | NUMBER(7,3) | sim | — |
| 245 | `PERC_CUSTO_FIXO_KITATACADO` | NUMBER(7,3) | sim | — |
| 246 | `PERC_DESC_MAX_KIT_ATACADO` | NUMBER(18,5) | sim | — |
| 247 | `PERC_ICMS` | NUMBER(7,3) | sim | — |
| 248 | `PERC_ICMS_ATACADO` | NUMBER(7,3) | sim | — |
| 249 | `PERC_ICMS_KIT` | NUMBER(7,3) | sim | — |
| 250 | `PERC_ICMS_KITATACADO` | NUMBER(7,3) | sim | — |
| 251 | `PERC_IRRF` | NUMBER(7,3) | sim | — |
| 252 | `PERC_IVA` | NUMBER(5,2) | sim | `0.00` |
| 253 | `PERC_LUCRO` | NUMBER(7,3) | sim | — |
| 254 | `PERC_LUCRO_ATACADO` | NUMBER(7,3) | sim | — |
| 255 | `PERC_LUCRO_KIT` | NUMBER(7,3) | sim | — |
| 256 | `PERC_LUCRO_KITATACADO` | NUMBER(7,3) | sim | — |
| 257 | `PERC_LUCRO_MINIMO` | NUMBER(7,3) | sim | — |
| 258 | `PERC_LUCRO_MINIMO_ATACADO` | NUMBER(7,3) | sim | — |
| 259 | `PERC_LUCRO_MINIMO_KIT` | NUMBER(7,3) | sim | — |
| 260 | `PERC_LUCRO_MINIMO_KITATACADO` | NUMBER(7,3) | sim | — |
| 261 | `PERC_PIS` | NUMBER(18,5) | sim | — |
| 262 | `PERC_REDUCAO70` | NUMBER(5,3) | sim | — |
| 263 | `PERC_REDUTOR` | NUMBER(5,2) | sim | `0.00` |
| 264 | `PERMITE_VENDA_FRACIONADA` | CHAR(1) | sim | `'N'` |
| 265 | `PESAVEL` | CHAR(1) | sim | `'N'` |
| 266 | `PESAVEL_PRECO_FIXO` | CHAR(1) | sim | — |
| 267 | `PESO_RESIDUO` | NUMBER(15,3) | sim | `0` |
| 268 | `PESO_TOTAL` | NUMBER(15,3) | sim | `0` |
| 269 | `PESO_UNIDADE` | NUMBER(15,3) | sim | `0` |
| 270 | `PESO_UNIDADE_LIQUIDO` | NUMBER(15,3) | sim | — |
| 271 | `PHARMA_SYSTEM` | CHAR(1) | sim | — |
| 272 | `PIS_COFINS` | NUMBER(1,0) | sim | `0` |
| 273 | `PORTARIA` | NUMBER(8,0) | sim | — |
| 274 | `POSSUI_CONTRIB_PREV` | CHAR(1) | sim | — |
| 275 | `PRAZO_MAXIMO` | NUMBER(3,0) | sim | `0` |
| 276 | `PRECO_ATACADO_KIT` | NUMBER(15,2) | sim | — |
| 277 | `PRECO_DOLAR` | NUMBER(15,2) | sim | — |
| 278 | `PRECO_DOLAR_ATACADO` | NUMBER(15,2) | sim | — |
| 279 | `PRECO_INDEXADO` | CHAR(1) | sim | `'N'` |
| 280 | `PRECO_MAXIMO_CONSUMIDOR` | NUMBER(18,5) | sim | — |
| 281 | `PRINCIPIO_ID` | NUMBER(*,*) | sim | — |
| 282 | `PROCESSO_ALTERACAO` | VARCHAR2(50) | sim | — |
| 283 | `PRODUTO_AGROPECUARIO` | CHAR(1) | sim | — |
| 284 | `PRODUTO_DESTINADO_IMOBILIZADO` | CHAR(1) | sim | — |
| 285 | `PRODUTO_ID` | NUMBER(38,0) | NÃO | — |
| 286 | `PRODUTO_MODELO` | CHAR(1) | sim | `'N'` |
| 287 | `PRODUTO_NOVO` | CHAR(1) | sim | `'S'` |
| 288 | `PRODUTO_PAI` | NUMBER(38,0) | sim | — |
| 289 | `PRODUTO_SIMILAR` | NUMBER(38,0) | sim | — |
| 290 | `PRODUTO_TRNCENTRE` | CHAR(1) | sim | `'N'` |
| 291 | `PROD_EXIG_CRM_MEDICO` | CHAR(1) | sim | — |
| 292 | `PROD_LOREAL` | CHAR(1) | sim | — |
| 293 | `PROD_PROMOCIONAL_CASTROL` | CHAR(1) | sim | `'N'` |
| 294 | `PROFUNDIDADE` | NUMBER(15,4) | sim | — |
| 295 | `PROTEINAS` | NUMBER(15,2) | sim | — |
| 296 | `PSICOTROPICO` | CHAR(1) | sim | `'N'` |
| 297 | `QTD_MAXIMA_PDV` | NUMBER(*,*) | sim | — |
| 298 | `QTD_PROMOCAO` | NUMBER(15,2) | sim | — |
| 299 | `QTD_PROMOCAO_ATACADO` | NUMBER(15,2) | sim | — |
| 300 | `QTD_UND_PALETE` | NUMBER(15,2) | sim | `0` |
| 301 | `QUANTIDADE_COMBINADA` | NUMBER(*,*) | sim | — |
| 302 | `QUANTIDADE_PGTO_COMBINADA` | NUMBER(*,*) | sim | — |
| 303 | `REDUTOR_COMISSAO_DUPLICATA` | NUMBER(17,4) | sim | — |
| 304 | `REGISTRADO` | CHAR(1) | sim | `'N'` |
| 305 | `RETIRAR_DA_LISTA_DE_PRECO` | CHAR(1) | sim | `'N'` |
| 306 | `SAIS_ID` | VARCHAR2(20) | sim | — |
| 307 | `SEGURADORA_ID` | VARCHAR2(18) | sim | — |
| 308 | `SEGURO` | CHAR(1) | sim | `'N'` |
| 309 | `SERVICO_PIS_COFINS_CUMULATIVO` | CHAR(1) | sim | — |
| 310 | `SERV_CSSL_RETIDO` | NUMBER(18,3) | sim | — |
| 311 | `SERV_IR_RETIDO` | NUMBER(18,3) | sim | — |
| 312 | `SITE_ESPECIFICACOES` | VARCHAR2(100) | sim | — |
| 313 | `SIT_TRIB_COFINS` | VARCHAR2(2) | sim | — |
| 314 | `SIT_TRIB_PIS` | VARCHAR2(2) | sim | — |
| 315 | `SODIO` | NUMBER(15,2) | sim | — |
| 316 | `TAMANHO` | VARCHAR2(5) | sim | — |
| 317 | `TEMPO_PREVISTO` | VARCHAR2(5) | sim | — |
| 318 | `TIPO_CADASTRO` | CHAR(1) | sim | `'P'` |
| 319 | `TIPO_PRODUTO` | CHAR(1) | sim | `'0'` |
| 320 | `TIPO_PRODUTO_SELFCOLOR` | CHAR(1) | sim | `'B'` |
| 321 | `TIPO_QTD` | VARCHAR2(2) | sim | — |
| 322 | `TIPO_SEGURO` | NUMBER(38,0) | sim | — |
| 323 | `TIPO_SUBSTITUICAO` | CHAR(1) | sim | `'1'` |
| 324 | `ULT_CUSTO_VENDA` | NUMBER(18,5) | sim | `0.00` |
| 325 | `ULT_MARK_UP_PRAZO` | NUMBER(16,5) | sim | — |
| 326 | `ULT_MARK_UP_VISTA` | NUMBER(16,5) | sim | — |
| 327 | `UNIDADE` | VARCHAR2(6) | sim | — |
| 328 | `UNIDADE_COMPRA` | VARCHAR2(6) | sim | — |
| 329 | `USO_CONTINUO` | CHAR(1) | sim | `'N'` |
| 330 | `USUARIO_ALTERACAO` | VARCHAR2(20) | sim | — |
| 331 | `USUARIO_ALTERACAO_PRECO` | VARCHAR2(20) | sim | — |
| 332 | `USUARIO_ALTERACAO_PROMOCAO` | VARCHAR2(20) | sim | — |
| 333 | `VALIDADE` | NUMBER(4,0) | sim | — |
| 334 | `VALOR_ENERGETICO` | VARCHAR2(20) | sim | — |
| 335 | `VALOR_IPI` | NUMBER(15,2) | sim | `0` |
| 336 | `VIDALINK` | CHAR(1) | sim | `'N'` |
| 337 | `VLR_PROMOCAO_01` | NUMBER(18,5) | sim | `0.00` |
| 338 | `VLR_PROMOCAO_02` | NUMBER(18,5) | sim | `0.00` |
| 339 | `VOLUME` | NUMBER(15,3) | sim | `0` |
| 340 | `FC_BONIFICACAO_COMPRA` | NUMBER(18,5) | sim | — |
| 341 | `MARGEM_IDEAL` | NUMBER(18,3) | sim | — |
| 342 | `FC_DIFALSIMPLES` | NUMBER(18,5) | sim | — |
| 343 | `MARGEM_IDEAL_INICIO` | NUMBER(18,3) | sim | — |
| 344 | `PERMITE_VENDA_CONSIGNADO` | CHAR(1) | sim | — |
| 345 | `FC_FCP` | NUMBER(18,2) | sim | — |
| 346 | `INDICE_QTD_TRIB` | NUMBER(18,4) | sim | — |
| 347 | `NCM_ANTIGO` | VARCHAR2(15) | sim | — |
| 348 | `FATORPADRAO` | CHAR(1) | sim | — |
| 349 | `CODIGO_CEST` | VARCHAR2(9) | sim | — |
| 350 | `CONTEUDO_IMPORTACAO` | NUMBER(18,2) | sim | — |
| 351 | `CUSTO_COMPRA_CMV` | NUMBER(18,5) | sim | — |
| 352 | `DATA_ULTIMA_MODIFICACAO_CI` | DATE | sim | — |
| 353 | `DESCRICAO_OLD` | VARCHAR2(200) | sim | — |
| 354 | `EXIGE_CHECKOUT` | CHAR(1) | sim | `'S'` |
| 355 | `FOTOGRAFIA` | LONG RAW(0) | sim | — |
| 356 | `VALOR_IMPORTADO` | NUMBER(18,2) | sim | — |
| 357 | `VALOR_SAIDA_INT` | NUMBER(18,2) | sim | — |
| 358 | `CODIGO_ANVISA_ISENTO` | CHAR(1) | sim | — |
| 359 | `MOTIVO_ANVISA_ISENTO` | VARCHAR2(255) | sim | — |
| 360 | `ATIVIDADE_ECONOMICA` | VARCHAR2(80) | sim | — |
| 361 | `CLASS_PRODUTOS_ID` | VARCHAR2(30) | sim | — |
| 362 | `QTD_EMBALAGEM` | NUMBER(15,4) | sim | — |
| 363 | `UNIDADE_DESTINO` | VARCHAR2(6) | sim | — |
| 364 | `UNIDADE_ORIGEM` | VARCHAR2(6) | sim | — |
| 365 | `COD_ITEM_IPM` | VARCHAR2(60) | sim | — |
| 366 | `QTD_MINIMA_ATACADO` | NUMBER(*,*) | sim | — |
| 367 | `EMB_FRACIONADA` | NUMBER(18,5) | sim | `1` |
| 368 | `EMB_FRACIONADA_BKP` | NUMBER(15,5) | sim | — |
| 369 | `PERC_GLP` | NUMBER(15,2) | sim | — |
| 370 | `PERC_GNI` | NUMBER(15,2) | sim | — |
| 371 | `PERC_GNN` | NUMBER(15,2) | sim | — |
| 372 | `VLR_PARTIDA` | NUMBER(15,2) | sim | — |
| 373 | `ATUALIZAR_API` | CHAR(1) | sim | `'N'` |
| 374 | `SINCRONIZADO_API` | CHAR(1) | sim | `'N'` |
| 375 | `CATEGORIA_ID` | VARCHAR2(30) | sim | — |
| 376 | `CATEGORIA_NOME` | VARCHAR2(200) | sim | — |
| 377 | `TECNOSPEED_COR_ID` | VARCHAR2(30) | sim | — |
| 378 | `TECNOSPEED_COR_VALUE` | VARCHAR2(40) | sim | — |
| 379 | `TECNOSPEED_TAMANHO_ID` | VARCHAR2(30) | sim | — |
| 380 | `TECNOSPEED_TAMANHO_VALUE` | VARCHAR2(40) | sim | — |
| 381 | `TECNOSPEED_VOLTAGEM` | VARCHAR2(25) | sim | — |
| 382 | `API_PRODUTOID` | VARCHAR2(30) | sim | — |
| 383 | `API_PRODUTOID_ML` | VARCHAR2(60) | sim | — |
| 384 | `CUSTO_FABRICACAO` | NUMBER(18,5) | sim | — |
| 385 | `CUSTO_GASTOS_GERAIS` | NUMBER(18,2) | sim | — |
| 386 | `CUSTO_MAO_OBRA` | NUMBER(18,2) | sim | — |
| 387 | `FC_GASTOS_GERAIS` | NUMBER(18,5) | sim | — |
| 388 | `FC_MAO_OBRA` | NUMBER(18,5) | sim | — |
| 389 | `ESTOQUE_API` | CHAR(1) | sim | `'N'` |
| 390 | `API_TIPO_ANUNCIO_ML` | CHAR(1) | sim | `0` |
| 391 | `PERC_COMISSAO_ATACADO_INTERNET` | NUMBER(7,3) | sim | — |
| 392 | `PERC_COMISSAO_VAREJO_INTERNET` | NUMBER(7,3) | sim | — |
| 393 | `PERC_CUSTO_FIXO_ATACADO_INTERNET` | NUMBER(7,3) | sim | — |
| 394 | `PERC_CUSTO_FIXO_VAREJO_INTERNET` | NUMBER(7,3) | sim | — |
| 395 | `PERC_ICMS_ATACADO_INTERNET` | NUMBER(7,3) | sim | — |
| 396 | `PERC_ICMS_VAREJO_INTERNET` | NUMBER(7,3) | sim | — |
| 397 | `PERC_LUCRO_ATACADO_INTERNET` | NUMBER(7,3) | sim | — |
| 398 | `PERC_LUCRO_MIN_ATACADO_INTERNET` | NUMBER(7,3) | sim | — |
| 399 | `PERC_LUCRO_MIN_VAREJO_INTERNET` | NUMBER(7,3) | sim | — |
| 400 | `PERC_LUCRO_VAREJO_INTERNET` | NUMBER(7,3) | sim | — |
| 401 | `PERC_CUSTO_FIXO_ATAC_INTERNET` | NUMBER(7,3) | sim | — |
| 402 | `PERC_CUSTO_FIXO_VAR_INTERNET` | NUMBER(7,3) | sim | — |
| 403 | `PERC_LUCRO_MIN_ATAC_INTERNET` | NUMBER(7,3) | sim | — |
| 404 | `CARBOIDRATOS2` | NUMBER(15,2) | sim | — |
| 405 | `FIBRA_ALIMENTAR2` | NUMBER(15,2) | sim | — |
| 406 | `GORDURAS_SATURADAS2` | NUMBER(15,2) | sim | — |
| 407 | `GORDURAS_TOTAIS2` | NUMBER(15,2) | sim | — |
| 408 | `GORDURAS_TRANS2` | NUMBER(15,2) | sim | — |
| 409 | `PORCAO` | VARCHAR2(20) | sim | — |
| 410 | `PORCAO2` | VARCHAR2(20) | sim | — |
| 411 | `PROTEINAS2` | NUMBER(15,2) | sim | — |
| 412 | `SODIO2` | NUMBER(15,2) | sim | — |
| 413 | `VALOR_ENERGETICO2` | VARCHAR2(20) | sim | — |
| 414 | `ACUCARES_ADICIONAIS1` | NUMBER(15,2) | sim | — |
| 415 | `ACUCARES_ADICIONAIS2` | NUMBER(15,2) | sim | — |
| 416 | `ACUCARES_TOTAIS1` | NUMBER(15,2) | sim | — |
| 417 | `ACUCARES_TOTAIS2` | NUMBER(15,2) | sim | — |
| 418 | `PCT_ACUCARES_ADICIONAIS` | NUMBER(15,2) | sim | — |
| 419 | `PCT_ACUCARES_TOTAIS` | NUMBER(15,2) | sim | — |
| 420 | `PORCOES_EMBALAGEM1` | VARCHAR2(20) | sim | — |
| 421 | `PORCOES_EMBALAGEM2` | VARCHAR2(20) | sim | — |
| 422 | `DATA_HORA_ALTERACAO_API` | DATE | sim | — |
| 423 | `DATA_HORA_INCLUSAO_API` | DATE | sim | — |
| 424 | `API_METAFIELDS_KEY` | VARCHAR2(200) | sim | — |
| 425 | `API_METAFIELDS_VALUE` | VARCHAR2(200) | sim | — |
| 426 | `API_LOTE_UPINSERT` | VARCHAR2(100) | sim | — |
| 427 | `ENDERECO_FOTO1` | VARCHAR2(300) | sim | — |
| 428 | `ENDERECO_FOTO2` | VARCHAR2(300) | sim | — |
| 429 | `ENDERECO_FOTO3` | VARCHAR2(300) | sim | — |
| 430 | `FC_CBS` | NUMBER(18,5) | sim | — |
| 431 | `FC_IBS` | NUMBER(18,5) | sim | — |
| 432 | `FC_IS` | NUMBER(18,5) | sim | — |
| 433 | `CNAE` | VARCHAR2(9) | sim | — |
| 434 | `FABRICANTE_AGRORECEITA` | VARCHAR2(200) | sim | — |
| 435 | `ID_AGRORECEITA` | NUMBER(*,*) | sim | — |
| 436 | `NOME_COMERCIAL_AGRORECEITA` | VARCHAR2(200) | sim | — |
| 437 | `NOME_TECNICO_AGRORECEITA` | VARCHAR2(200) | sim | — |
| 438 | `RECEITUARIO_DISPENSADO_AGRORECEITA` | VARCHAR2(3) | sim | — |
| 439 | `REGISTRO_MAPA` | VARCHAR2(10) | sim | — |
| 440 | `CODIGO_OPERACAO_NFSE` | VARCHAR2(10) | sim | — |
| 441 | `ENVIAR_DADOS_IMOVEL_NFSE` | CHAR(1) | sim | — |
| 442 | `TIPO_TRIBUTACAO_ISS` | NUMBER(*,*) | sim | — |

#### `PRODUTOS_EMPRESAS` (38 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `CODIGO_CEST` | VARCHAR2(9) | sim | — |
| 2 | `CODIGO_FICHA` | VARCHAR2(40) | sim | — |
| 3 | `CONTEUDO_IMPORTACAO` | NUMBER(18,2) | sim | — |
| 4 | `CST_IPI_ENTRADA` | VARCHAR2(2) | sim | — |
| 5 | `CST_IPI_ENTRADA_NT` | VARCHAR2(2) | sim | — |
| 6 | `DATA_HORA_ALTERACAO` | DATE | sim | `sysdate` |
| 7 | `DATA_ULTIMA_MODIFICACAO_CI` | DATE | sim | — |
| 8 | `EMPRESA_ALTERACAO` | VARCHAR2(18) | sim | — |
| 9 | `EMPRESA_ID` | VARCHAR2(18) | NÃO | — |
| 10 | `FCI_INFORMADO_AUTOMATICO` | CHAR(1) | sim | — |
| 11 | `GRUPO_ICMS_ID` | NUMBER(*,*) | sim | — |
| 12 | `GRUPO_IPI_ID` | NUMBER(*,*) | sim | — |
| 13 | `GRUPO_ISSQN` | NUMBER(*,*) | sim | — |
| 14 | `GRUPO_PIS` | NUMBER(*,*) | sim | — |
| 15 | `GRUPO_TRIBUTARIO_ID` | NUMBER(*,*) | sim | — |
| 16 | `NAO_APLICAR_DESCONTO_LINHA` | CHAR(1) | sim | — |
| 17 | `NEW_GRUPO_PIS_COFINS_ID` | NUMBER(*,*) | sim | — |
| 18 | `PROCESSO_ALTERACAO` | VARCHAR2(50) | sim | — |
| 19 | `PRODUTO_ID` | NUMBER(*,*) | NÃO | — |
| 20 | `USUARIO_ALTERACAO` | VARCHAR2(20) | sim | — |
| 21 | `VALOR_IMPORTADO` | NUMBER(18,2) | sim | — |
| 22 | `VALOR_SAIDA_INT` | NUMBER(18,2) | sim | — |
| 23 | `DESCONTINUADO` | CHAR(1) | sim | — |
| 24 | `INTEGRAR_APIQUALFARMACIA` | CHAR(1) | sim | — |
| 25 | `TIPO_ITEM` | CHAR(2) | sim | — |
| 26 | `BENEFICIO_DIFAL_SIMPLES` | CHAR(1) | sim | — |
| 27 | `PRODUTO_MEDICAMENTO` | CHAR(1) | sim | — |
| 28 | `UTILIZA_LOTE` | CHAR(1) | sim | — |
| 29 | `UTILIZA_SERIAL` | CHAR(1) | sim | — |
| 30 | `BLOQUEAR_PRODUTO` | CHAR(1) | sim | — |
| 31 | `DETALHE_CONTA01` | VARCHAR2(4000) | sim | — |
| 32 | `DETALHE_CONTA02` | VARCHAR2(4000) | sim | — |
| 33 | `DIAS_LIMITE_LOTE` | NUMBER(*,*) | sim | — |
| 34 | `DISPONIVEL_LICITACAO` | CHAR(1) | sim | `'S'` |
| 35 | `EXIGE_CHECKOUT` | CHAR(1) | sim | `'S'` |
| 36 | `ESTOQUE_MAXIMO` | NUMBER(18,5) | sim | — |
| 37 | `GRUPO_IBSCBS_ID` | NUMBER(*,*) | sim | — |
| 38 | `GRUPO_IS_ID` | NUMBER(*,*) | sim | — |

#### `ESTOQUES` (53 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `BLOQUEADO` | NUMBER(18,5) | sim | `0` |
| 2 | `CLASSE_ABC_COMPRA` | CHAR(1) | sim | — |
| 3 | `DATA_HORA_ALTERACAO` | DATE | sim | — |
| 4 | `DATA_HORA_ALTERACAO_OUTROS` | DATE | sim | — |
| 5 | `DT_INVENTARIO` | DATE | sim | — |
| 6 | `DT_ULT_ENTRADA` | DATE | sim | — |
| 7 | `DT_ULT_INVENTARIO` | DATE | sim | — |
| 8 | `DT_ULT_SAIDA` | DATE | sim | — |
| 9 | `EMPRESA_ALTERACAO` | VARCHAR2(18) | sim | — |
| 10 | `EMPRESA_ALTERACAO_OUTROS` | VARCHAR2(18) | sim | — |
| 11 | `EMPRESA_ID` | VARCHAR2(18) | NÃO | — |
| 12 | `ENDERECO_01` | VARCHAR2(20) | sim | — |
| 13 | `ENDERECO_02` | VARCHAR2(10) | sim | — |
| 14 | `ENTRADAS_MES` | NUMBER(18,5) | sim | — |
| 15 | `ESTIMATIVA` | NUMBER(18,5) | sim | `0` |
| 16 | `ESTOQUE_ATUAL` | NUMBER(18,5) | sim | `0` |
| 17 | `ESTOQUE_ENTREGA` | NUMBER(18,5) | sim | `0` |
| 18 | `ESTOQUE_INVENTARIO` | NUMBER(18,5) | sim | `0` |
| 19 | `ESTOQUE_MINIMO` | NUMBER(18,5) | sim | `0` |
| 20 | `ESTOQUE_PENDENTE` | NUMBER(18,5) | sim | `0` |
| 21 | `LANC_INVENTARIO` | NUMBER(18,5) | sim | — |
| 22 | `LOCADO` | NUMBER(18,5) | sim | — |
| 23 | `MINIMO_PROVISORIO` | NUMBER(18,5) | sim | — |
| 24 | `NOVO_PRECO` | NUMBER(18,5) | sim | — |
| 25 | `NOVO_PRECO_ATACADO` | NUMBER(18,5) | sim | — |
| 26 | `NOVO_PRECO_ATACADO_KIT` | NUMBER(18,5) | sim | — |
| 27 | `NOVO_PRECO_DOLAR` | NUMBER(18,5) | sim | — |
| 28 | `NOVO_PRECO_KIT` | NUMBER(18,5) | sim | — |
| 29 | `PERCENTUAL_DESC_MAX` | NUMBER(15,2) | sim | — |
| 30 | `PERCENTUAL_DESC_MAX_ATACADO` | NUMBER(15,2) | sim | — |
| 31 | `PERCENTUAL_DESC_MAX_KIT` | NUMBER(15,2) | sim | — |
| 32 | `PERCENTUAL_DESC_MAX_KIT_ATAC` | NUMBER(18,5) | sim | — |
| 33 | `PROCESSO_ALTERACAO` | VARCHAR2(50) | sim | — |
| 34 | `PRODUTO_ID` | NUMBER(38,0) | NÃO | — |
| 35 | `RESERVA` | NUMBER(18,5) | sim | `0` |
| 36 | `SAIDAS_MES` | NUMBER(18,5) | sim | — |
| 37 | `SAIDA_MES_01` | NUMBER(18,5) | sim | — |
| 38 | `SAIDA_MES_02` | NUMBER(18,5) | sim | — |
| 39 | `SAIDA_MES_03` | NUMBER(18,5) | sim | — |
| 40 | `SAIDA_MES_04` | NUMBER(18,5) | sim | — |
| 41 | `SAIDA_MES_05` | NUMBER(18,5) | sim | — |
| 42 | `SAIDA_MES_06` | NUMBER(18,5) | sim | — |
| 43 | `SAIDA_MES_07` | NUMBER(18,5) | sim | — |
| 44 | `SAIDA_MES_08` | NUMBER(18,5) | sim | — |
| 45 | `SAIDA_MES_09` | NUMBER(18,5) | sim | — |
| 46 | `SAIDA_MES_10` | NUMBER(18,5) | sim | — |
| 47 | `SAIDA_MES_11` | NUMBER(18,5) | sim | — |
| 48 | `SAIDA_MES_12` | NUMBER(18,5) | sim | — |
| 49 | `SIAI_RESERVA_PRODUCAO` | NUMBER(18,5) | sim | — |
| 50 | `TIPO_INVENTARIO` | VARCHAR2(1) | sim | — |
| 51 | `USUARIO_ALTERACAO` | VARCHAR2(20) | sim | — |
| 52 | `USUARIO_ALTERACAO_OUTROS` | VARCHAR2(20) | sim | — |
| 53 | `VLR_VENDAS_MES` | NUMBER(15,2) | sim | — |

### Execução de serviços — módulo OS

#### `OS_CAPA_OS` (155 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `APARELHO_ID` | NUMBER(*,*) | sim | — |
| 2 | `ATENDENTE_ID` | VARCHAR2(10) | sim | — |
| 3 | `BAIRRO` | VARCHAR2(30) | sim | — |
| 4 | `BAIXA_AUTOMATICA` | CHAR(1) | sim | `'N'` |
| 5 | `BENS_ID` | NUMBER(*,*) | sim | — |
| 6 | `CADASTRO_ID` | VARCHAR2(18) | sim | — |
| 7 | `CARTAO` | NUMBER(15,2) | sim | — |
| 8 | `CEP` | VARCHAR2(10) | sim | — |
| 9 | `CGC_PASSANTE` | VARCHAR2(18) | sim | — |
| 10 | `CHASSIS_VEICULO` | VARCHAR2(20) | sim | — |
| 11 | `CHEQUE_AP` | NUMBER(15,2) | sim | — |
| 12 | `CHEQUE_AV` | NUMBER(15,2) | sim | — |
| 13 | `CIDADE_ESTADO` | VARCHAR2(40) | sim | — |
| 14 | `CLIENTE_ID` | NUMBER(*,*) | sim | — |
| 15 | `COMPL_CADASTRO_ID` | VARCHAR2(2) | sim | — |
| 16 | `CONDICAO_ID` | NUMBER(15,2) | sim | — |
| 17 | `CONTATO` | VARCHAR2(2000) | sim | — |
| 18 | `CONVENIADO_ID` | NUMBER(38,0) | sim | — |
| 19 | `CONVENIO` | CHAR(1) | sim | `'N'` |
| 20 | `CORES_ID` | NUMBER(*,*) | sim | — |
| 21 | `COTACAO_DOLAR` | NUMBER(15,2) | sim | — |
| 22 | `DATA_ABERTURA` | DATE | sim | — |
| 23 | `DATA_CANCELAMENTO` | DATE | sim | — |
| 24 | `DATA_CHAMADA` | DATE | sim | — |
| 25 | `DATA_EMISSAO_NF` | DATE | sim | — |
| 26 | `DATA_ENTRADA` | DATE | sim | — |
| 27 | `DATA_ENTREGA` | DATE | sim | — |
| 28 | `DATA_FABRICACAO` | DATE | sim | — |
| 29 | `DATA_FECHAMENTO` | DATE | sim | — |
| 30 | `DATA_HORA_FIM_OS` | DATE | sim | — |
| 31 | `DATA_HORA_INICIO_OS` | DATE | sim | — |
| 32 | `DATA_MARCADA` | DATE | sim | — |
| 33 | `DATA_PREVISAO_ENTREGA` | DATE | sim | — |
| 34 | `DATA_SAIDA` | DATE | sim | — |
| 35 | `DATA_VISITADO` | DATE | sim | — |
| 36 | `DATA_VISITAR` | DATE | sim | — |
| 37 | `DDD` | VARCHAR2(4) | sim | — |
| 38 | `DEFEITO_1` | NUMBER(*,*) | sim | — |
| 39 | `DEFEITO_2` | NUMBER(*,*) | sim | — |
| 40 | `DEFEITO_3` | NUMBER(*,*) | sim | — |
| 41 | `DEFEITO_4` | NUMBER(*,*) | sim | — |
| 42 | `DEFEITO_5` | NUMBER(*,*) | sim | — |
| 43 | `DEPENDENTE_ID` | NUMBER(38,0) | sim | — |
| 44 | `DESCRICAO_BEM` | VARCHAR2(40) | sim | — |
| 45 | `DESCRICAO_NFSE` | VARCHAR2(2000) | sim | — |
| 46 | `DIAS_RESERVA` | NUMBER(3,0) | sim | — |
| 47 | `DINHEIRO` | NUMBER(15,2) | sim | — |
| 48 | `DUPLICATA` | NUMBER(15,2) | sim | — |
| 49 | `EDITANDO` | CHAR(1) | sim | `'N'` |
| 50 | `EMITIDO_NF` | VARCHAR2(1) | sim | — |
| 51 | `EMPRESA_ID` | VARCHAR2(18) | NÃO | — |
| 52 | `ENDERECO` | VARCHAR2(65) | sim | — |
| 53 | `ENDERECO_ARQ_ANEXO` | VARCHAR2(4000) | sim | — |
| 54 | `E_MAIL` | VARCHAR2(80) | sim | — |
| 55 | `FONE_FAX` | VARCHAR2(10) | sim | — |
| 56 | `FONE_VOZ` | VARCHAR2(10) | sim | — |
| 57 | `FUNCIONARIO_ID` | VARCHAR2(10) | sim | — |
| 58 | `GARANTIA_SERVICO_DIAS` | NUMBER(3,0) | sim | — |
| 59 | `HORA_ABERTURA` | VARCHAR2(5) | sim | — |
| 60 | `HORA_ENTRADA` | VARCHAR2(5) | sim | — |
| 61 | `HORA_ENTREGA` | VARCHAR2(5) | sim | — |
| 62 | `HORA_MARCADA` | VARCHAR2(11) | sim | — |
| 63 | `HORA_SAIDA` | VARCHAR2(5) | sim | — |
| 64 | `HORA_VISITADO` | VARCHAR2(5) | sim | — |
| 65 | `HORA_VISITAR` | VARCHAR2(5) | sim | — |
| 66 | `IDENTIFICADOR_BEM` | NUMBER(7,0) | sim | — |
| 67 | `INDICADOR_PRESENCA` | NUMBER(*,*) | sim | — |
| 68 | `INDICE_CUSTO_MEDIO` | NUMBER(16,5) | sim | — |
| 69 | `INFO_COMPL_1` | VARCHAR2(50) | sim | — |
| 70 | `INFO_COMPL_2` | VARCHAR2(50) | sim | — |
| 71 | `INFO_COMPL_3` | VARCHAR2(50) | sim | — |
| 72 | `INFO_COMPL_4` | VARCHAR2(50) | sim | — |
| 73 | `INSC_ESTADUAL` | VARCHAR2(18) | sim | — |
| 74 | `KM_FINAL` | NUMBER(*,*) | sim | — |
| 75 | `KM_INICIAL` | NUMBER(*,*) | sim | — |
| 76 | `LAUDO_TECNICO` | CHAR(1) | sim | — |
| 77 | `MANUTENCAO` | CHAR(1) | sim | — |
| 78 | `MENSAGEM` | VARCHAR2(2000) | sim | — |
| 79 | `MODELO` | VARCHAR2(20) | sim | — |
| 80 | `MOTIVO_1` | NUMBER(*,*) | sim | — |
| 81 | `MOTIVO_2` | NUMBER(*,*) | sim | — |
| 82 | `MOTIVO_3` | NUMBER(*,*) | sim | — |
| 83 | `MOTIVO_4` | NUMBER(*,*) | sim | — |
| 84 | `MOTIVO_5` | NUMBER(*,*) | sim | — |
| 85 | `NOTA_FISCAL` | VARCHAR2(8) | sim | — |
| 86 | `NUMERO_CONTROLE` | VARCHAR2(15) | sim | — |
| 87 | `NUMERO_OS` | NUMBER(*,*) | NÃO | — |
| 88 | `NUMERO_PRISMA` | NUMBER(*,*) | sim | — |
| 89 | `NUMERO_SERIE` | VARCHAR2(20) | sim | — |
| 90 | `OBSERVACAO` | VARCHAR2(4000) | sim | — |
| 91 | `OBSERVACOES` | VARCHAR2(4000) | sim | — |
| 92 | `OCORRENCIA_ID` | NUMBER(*,*) | sim | — |
| 93 | `ORIGEM_OS` | VARCHAR2(20) | sim | — |
| 94 | `PAGAR_COMISSAO` | CHAR(1) | sim | `'S'` |
| 95 | `PCT_DESCONTO` | NUMBER(5,2) | sim | — |
| 96 | `PCT_FRETE` | NUMBER(15,2) | sim | — |
| 97 | `PEDIDO_ID` | NUMBER(*,*) | sim | — |
| 98 | `PLACA_VEICULO` | VARCHAR2(7) | sim | — |
| 99 | `PORTADOR_ID` | NUMBER(*,*) | sim | — |
| 100 | `PRAZO_ENTREGA_DIAS` | NUMBER(2,0) | sim | — |
| 101 | `PROCESSO_ALTERACAO` | VARCHAR2(50) | sim | — |
| 102 | `PROVIDENCIA_1` | NUMBER(*,*) | sim | — |
| 103 | `PROVIDENCIA_2` | NUMBER(*,*) | sim | — |
| 104 | `PROVIDENCIA_3` | NUMBER(*,*) | sim | — |
| 105 | `PROVIDENCIA_4` | NUMBER(*,*) | sim | — |
| 106 | `PROVIDENCIA_5` | NUMBER(*,*) | sim | — |
| 107 | `RATEAR_DESCONTO` | CHAR(1) | sim | — |
| 108 | `RATEAR_DESCONTO_SERVICO` | CHAR(1) | sim | — |
| 109 | `RATEAR_DESPESAS` | CHAR(1) | sim | — |
| 110 | `RAZAO_SOCIAL` | VARCHAR2(40) | sim | — |
| 111 | `REVENDEDOR` | VARCHAR2(40) | sim | — |
| 112 | `SEQ_REQUISICAO` | NUMBER(*,*) | sim | — |
| 113 | `SERVICO_EXECUTAR` | VARCHAR2(200) | sim | — |
| 114 | `SINAL_ID` | NUMBER(*,*) | sim | — |
| 115 | `STATUS` | VARCHAR2(1) | sim | — |
| 116 | `STATUS_DEVOLUCAO` | CHAR(1) | sim | — |
| 117 | `STATUS_LAUDO_TECNICO` | CHAR(1) | sim | — |
| 118 | `TECNICO_AGENDADO` | VARCHAR2(40) | sim | — |
| 119 | `TECNICO_ID` | VARCHAR2(10) | sim | — |
| 120 | `TECNICO_REJEITADO` | VARCHAR2(40) | sim | — |
| 121 | `TECNICO_SOLICITADO` | VARCHAR2(40) | sim | — |
| 122 | `TIPO_DESCONTO` | VARCHAR2(1) | sim | — |
| 123 | `TIPO_FRETE` | VARCHAR2(1) | sim | — |
| 124 | `TIPO_GARANTIA` | VARCHAR2(2) | sim | — |
| 125 | `TIPO_OS` | NUMBER(1,0) | sim | — |
| 126 | `TIPO_OS_ID` | NUMBER(*,*) | sim | — |
| 127 | `TOTAL_BRUTO` | NUMBER(15,2) | sim | — |
| 128 | `TOTAL_LIQUIDO` | NUMBER(15,2) | sim | — |
| 129 | `VALIDADE_PROPOSTA` | DATE | sim | — |
| 130 | `VALOR_DESCONTO` | NUMBER(15,2) | sim | — |
| 131 | `VEICULO` | VARCHAR2(40) | sim | — |
| 132 | `VENDEDOR_01` | VARCHAR2(40) | sim | — |
| 133 | `VENDEDOR_02` | VARCHAR2(40) | sim | — |
| 134 | `VENDEDOR_EXTERNO` | VARCHAR2(10) | sim | — |
| 135 | `VENDEDOR_INTERNO` | VARCHAR2(10) | sim | — |
| 136 | `VLR_CARTAO_CREDITO` | NUMBER(15,2) | sim | — |
| 137 | `VLR_DESCONTO` | NUMBER(15,2) | sim | — |
| 138 | `VLR_DESCONTOS_INFORMADO` | NUMBER(18,2) | sim | — |
| 139 | `VLR_DESCONTO_IMPOSTOS` | NUMBER(15,2) | sim | — |
| 140 | `VLR_DESPESAS` | NUMBER(15,2) | sim | — |
| 141 | `VLR_DESPESAS_INFORMADO` | NUMBER(18,2) | sim | — |
| 142 | `VLR_FRETE` | NUMBER(15,2) | sim | — |
| 143 | `VLR_IPI` | NUMBER(15,2) | sim | — |
| 144 | `VLR_RETENCAO` | NUMBER(15,2) | sim | — |
| 145 | `VOLTAGEM_AMPERAGEM` | VARCHAR2(7) | sim | — |
| 146 | `DT_ACOMPANHAMENTO` | DATE | sim | — |
| 147 | `DT_LIBERACAO` | DATE | sim | — |
| 148 | `STATUS_ACOMPANHAMENTO` | CHAR(1) | sim | — |
| 149 | `VLR_SINAL` | NUMBER(15,2) | sim | — |
| 150 | `REQUISICAO_CONSUMO` | NUMBER(*,*) | sim | — |
| 151 | `INDICACAO_ID` | NUMBER(*,*) | sim | — |
| 152 | `SERVICO_PRESTADO_CLIENTE` | CHAR(1) | sim | — |
| 153 | `NUMERO_OS_ORIGEM` | NUMBER(*,*) | sim | — |
| 154 | `CONTRATO_ID` | NUMBER(*,*) | sim | — |
| 155 | `VLR_TRIBUTOS` | NUMBER(18,5) | sim | — |

#### `OS_PRODUTOSERVICO` (3 colunas)

| # | Coluna | Tipo | Nulo? | Default |
|---:|---|---|---|---|
| 1 | `CONTRATO_ID` | NUMBER(38,0) | sim | — |
| 2 | `EMPRESA_ID` | VARCHAR2(18) | sim | — |
| 3 | `ID` | NUMBER(38,0) | sim | — |

