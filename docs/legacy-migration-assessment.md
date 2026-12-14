# Mapeamento do legado e avaliação de migração

> **Natureza:** análise estática dos fontes disponíveis; não altera nem executa
> operações contra Oracle. A stack recomendada considera a preferência expressa
> pelo usuário de aprender Rust e manter Rust/React como experiência de
> desenvolvimento.

## 1. Conclusão executiva

O SIAC DBManager legado é uma aplicação desktop Windows de administração de
bancos Oracle, não uma aplicação de manutenção de um banco SQLite local. A
documentação OKF mapeia 18 funcionalidades; os fontes mostram que o principal
fluxo começa em login SOAP, estabelece uma sessão Oracle via ODAC e executa
consultas, DML, DDL, ferramentas Oracle externas, relatório e e-mail.

O `NewSiacDbManager` começou como fundação técnica; agora inclui conexão Oracle,
prévia read-only de produtos ativos, conexões salvas protegidas por DPAPI e uma
grade DBA de usuários com exclusão protegida. Seu SQLite é local; **não substitui
o Oracle de negócio**. As demais funcionalidades do DBManager legado ainda não
estão implementadas.

**Recomendação proposta:** manter Rust/Tauri/React por corresponder ao objetivo
de aprendizado informado. A conexão read-only foi comprovada com crate
`oracle`/ODPI-C contra Oracle 19.3. SQLx continua configurado somente com SQLite
(`src-tauri/Cargo.toml:19`) e atende dados técnicos locais; não é o adapter
Oracle. Não trocar de stack silenciosamente. Se a prioridade mudar para paridade
Windows/Oracle com menor atrito, reavaliar C#/.NET com WPF e provider Oracle.

## 2. Evidência e confiança

### Inventário medido nos fontes atuais

| Item | Medição atual | Evidência |
|---|---:|---|
| Units `.pas` em `Fontes` | 29 / 11.666 linhas | Contagem dos arquivos atuais |
| Formulários `.dfm` em `Fontes` | 11 | Contagem dos arquivos atuais |
| `uViewMain.pas` | 3.233 linhas; 106 implementações de método | Varredura do arquivo atual |
| `uViewMain.dfm` | 1.527.121 bytes; 353 declarações `object` | Varredura do DFM atual |
| `TTabSheet` no DFM principal | 6 | `uViewMain.dfm:1110, 4696, 5393, 6259, 7172, 7532` |
| `TSplitView` no DFM principal | 4 | `uViewMain.dfm:575, 765, 879, 996` |
| Funcionalidades/rules/telas/integrations no OKF | 18 / 16 / 12 / 6 | `DOCUMENTACAO_OKF/STATUS-ANALISE.md:24-38` |

O OKF é uma boa base de rastreabilidade, mas é um snapshot anterior e seus
números/linhas divergem do código atual. Por exemplo, documentos descrevem oito
abas e seis `SplitViews`, enquanto o `uViewMain.dfm` atual contém seis abas e
quatro `SplitViews`. Os nomes `PageConversaoProdutos`,
`PageConversaoCadastros` e `SplitViewConversao` não aparecem nos fontes atuais.
O botão “Siac Movimento” chama apenas `ShowMessage` (`uViewMain.pas:1752-1755`).
Não tratar conversões como funcionalidades implementadas sem localizar código
ou requisito adicional.

### Limites da análise

As 18 funcionalidades têm evidência estática, mas o OKF registra os 18 fluxos
como não executados (`DOCUMENTACAO_OKF/05-FUNCIONALIDADES/FUNC-INDEX.md:76-83`).
Faltam base Oracle real, WSDL/serviço SOAP acessível, execução do Delphi e
capturas das telas (`DOCUMENTACAO_OKF/STATUS-ANALISE.md:79-86`). Portanto:

- **Alta confiança:** estrutura dos fontes, handlers, componentes e SQL literal
  encontrado.
- **Média confiança:** regra inferida por nomes, comentários e consultas.
- **Não verificado em runtime:** resultado real de DDL/DML, schema, permissões,
  integrações externas e aparência exata das telas.

## 3. Inicialização e fluxo principal

`SiacDBManager.dpr` abre o login modal antes de criar `TViewMain` e
`TDmModule` (`Fontes/SiacDBManager.dpr:32-50`). Após login, o formulário
principal apresenta a configuração Oracle; `FormShow` esconde as abas e começa
na página de configuração (`Fontes/uViewMain.pas:833-922`).

```mermaid
flowchart LR
  A["SiacDBManager.dpr"] --> B["Tform_login"]
  B --> C["TApi.Post / SOAP LoginTecnicoArqBase"]
  C --> D["TViewMain"]
  D --> E["TDmModule / TOraSession ODAC Direct"]
  E --> F["qryEmpresas / Oracle"]
  F --> G["Empresa selecionada / estado global"]
  G --> H["TViewMain handlers"]
  H --> I["Classes de negócio / TOraQuery / TOraScript"]
  H --> J["exp/imp/expdp/impdp via cmd.exe"]
  H --> K["SMTP / FastReport"]
```

O fluxo de conexão efetivo é `TViewMain.BtConectarClick` →
`TDmModule.ConectarBd` → `TOraSession` com `Options.Direct := True`; sucesso
abre `qryEmpresas` (`Fontes/uViewMain.pas:2544-2625`,
`Fontes/uDataModule.pas:36-72`). A seleção da empresa grava estado global e
carrega empresas de destino para transferências
(`Fontes/uViewMain.pas:3046-3120`).

## 4. Mapa visual

### Tela principal e formulários

| Superfície | Classe/arquivo | Conteúdo ou papel |
|---|---|---|
| Principal | `TViewMain`, `uViewMain.pas/.dfm` | 6 abas reais: empresas; troca de CNPJ; conexão/DBA; exclusão/transferência; limpeza de movimento; financeiro/créditos. |
| Login | `Tform_login`, `uViewlogin.pas/.dfm` | Usuário e senha, chamada SOAP e validação local de acesso. |
| Mensagem | `TViewMensagens`, `uViewMensagens.pas/.dfm` | Confirmação Sim/Não e mensagens do sistema. |
| Progresso | `TfrmProgressBar` / `TProgressHelper` | Feedback em geração/execução de scripts e operações em lote. |
| Exportação | `TViewOracleEXP`, `uViewOracleEXP.pas/.dfm` | Schema, dump, TNS, seleção de tabelas e preview do comando. |
| Importação | `TViewOracleIMP`, `uViewOracleIMP.pas/.dfm` | Dump, FromUser/ToUser, TNS, filtros e preview. |
| Relatório | `TuViewRelCadastros`, `unit_RelCadastros.pas/.dfm` | Consulta de cadastro e FastReport; o `.fr3` esperado não está disponível. |
| Legado não iniciado pelo `.dpr` | `TfrmPrincipal`, `Tform_empresaDados` | Caminho antigo de conexão/empresa; não faz parte do fluxo iniciado no entry point. |
| Dinâmicos | formulários criados em código | Confirmações e diálogos de lista/SQL, sem `.dfm` próprio. |

As 6 abas atuais são `PageInicial`, `PageTrocaEmpresa`, `PageConfigBD`,
`PageDeletaEmpresa`, `PageDeletaMovimento` e `PageTratarFinanceiro`
(`Fontes/uViewMain.pas:77-246`; `uViewMain.dfm`, linhas acima). O mapa OKF que
lista oito abas precisa ser corrigido contra essa versão dos fontes.

### Design System SIAC

O legado usa unidades compartilhadas em `SiacDBManager/DesignSystem`, além de
adaptadores em `Fontes/Siac.DesignSystem.Aplicacao.pas`. A paleta define Segoe UI,
cores de fundo/superfície/cabeçalho e medidas de referência em 96 DPI, com
`SacPx(Valor, PPI)` para escala (`DesignSystem/Siac.DesignSystem.Tema.pas:8-48`).
Os controles incluem `TSacBotao`, `TSacCampoTexto`, `TSacCombo`, `TSacGrade` e
`TSacBarraStatus` (`DesignSystem/Siac.DesignSystem.Controles.pas:13-114`);
há moldura, cabeçalho, arraste e botões de janela
(`DesignSystem/Siac.DesignSystem.Janelas.pas:9-39`).

`uViewMain.AplicarTemaDesignSystem` aplica tema, superfícies, botões e grades
(`Fontes/uViewMain.pas:545-654`). A biblioteca é VCL: não pode ser ligada
diretamente ao React/Tauri. Para manter a identidade, seus tokens, rótulos,
ícones, estados, navegação por teclado e medidas devem ser **traduzidos** para o
design system da stack de destino. Não há capturas do legado para garantir
fidelidade pixel a pixel.

## 5. Mapa das 18 funcionalidades

| ID | Funcionalidade e entrada principal | Classe/método principal | Integração/risco a considerar |
|---|---|---|---|
| 000001 | Login técnico — `Tform_login.btn_confirmaLoginClick` (`uViewlogin.pas:138-206`) | `TApi.Post` (`Api.Base.pas:78-162`); `SIAC_CriptografarSenha` | SOAP 1.2; WSDL indisponível; parsing manual e cifra reversível. |
| 000002 | Conexão Oracle — `TViewMain.BtConectarClick` (`uViewMain.pas:2544-2625`) | `TDmModule.ConectarBd/DesconectarBd` (`uDataModule.pas:36-72`) | ODAC Direct; exceções da conexão são engolidas. |
| 000003 | Consultar/selecionar empresas — `dbPrincipalEmpresasDblClick` (`uViewMain.pas:3046-3120`) | `TConsultaEmpresa.CarregarConsultaEmpresa` (`Classe.ConsultaEmpresa.pas:73-164`); `TClasseAtualizaComponentesTela` | Oracle `EMPRESAS/CIDADES`; seleção salva estado global. |
| 000004 | Trocar CNPJ — `btn_trocandoEmpresasClick` (`uViewMain.pas:1837-1962`) | `TManagerTrocaEmpresa.Gerar/GetScripts` (`classe.ManagerTrocaEmpresas.pas:78-112`) | UPDATE dinâmico por `COLS/USER_TABLES`; sem transação; texto mascarado pode ser gravado. |
| 000005 | Excluir empresa — `btn_deletandoEmpresasClick` (`uViewMain.pas:1195-1301`) | `TManagerDeleteEmpresa.Gerar/ValidarEmpresaPadrao` (`classe.ManagerDeleteEmpresa.pas:86-102,159-190`) | DELETE dinâmico e irreversível; sem transação. |
| 000006 | Transferir cadastros/funcionários — `btn_execCadastrosClick`/`btn_execFuncionariosClick` (`uViewMain.pas:1558-1625`) | `TransferirCadastros/TransferirFuncionarios` (`classe.ManagerDeleteEmpresa.pas:109-157`) | DML; predicado atual de funcionários é contraditório e não atualiza linhas. |
| 000007 | Desativar triggers/constraints — `btn_deleteTriggersClick` (`uViewMain.pas:1358-1442`) | `TScriptGeneratorTriggers.Gerar/Executar` (`classe.uScriptGeneratorTriggers.pas:27-82`) | DDL em massa; não foi localizada rotina ENABLE/reversão. |
| 000008 | Painel DBA — `btn_detalhesBDClick` (`uViewMain.pas:1444-1484`) | `TClasseConsultaBD.CarregarVersaoOracle`, `CarregarSessoesAtivas`, `CarregarTablespace`, `CarregarUsuarios`, `ExecutarBindsOracle` | Principalmente leitura de `V$*`/`DBA_*`; depende de privilégios Oracle. |
| 000009 | KILL SESSION / DROP USER — cliques nas grades (`uViewMain.pas:2930-3043`) | `TClasseConsultaBD.ExecutarKillSession/ExecutarDropUser` (`Classe.DBA.Oracle.pas:491-513`) | DDL/`ALTER SYSTEM`; alto impacto, permissão incompleta e SQL montado em string. |
| 000010 | Criar usuário Oracle — `btn_criarUsuarioClick`/`ExecutarScriptCriarUsuario` (`uViewMain.pas:1161-1193,3142+`) | Script SQL embutido no DFM | Script concede `DBA` e dezenas de roles; precisa ser redesenhado por princípio de menor privilégio. |
| 000011 | Exportar backup — `btn_exportBkpClick` (`uViewMain.pas:1649-1660`) → `TViewOracleEXP` | `TOracleExp.DetectarFerramentaOracle/ExecutarComandoVisivel` (`Classe.OracleExp.pas:174-224`) | `exp/expdp`, TNS e `cmd.exe`; senha aparece no comando/preview/log. |
| 000012 | Importar backup — `btn_importBkpClick` (`uViewMain.pas:1662-1673`) → `TViewOracleIMP` | `TOracleImpExp.ImportarDados/ExecutarComandoVisivel` (`Classe.OracleImp.pas:253-430`) | `imp/impdp`; pode usar `TABLE_EXISTS_ACTION=REPLACE`; ferramenta externa obrigatória. |
| 000013 | Limpar movimento — analisar/excluir (`uViewMain.pas:2112,1529-1556`) | `TClasseLimparMovimento.ExecutarAnaliseTabelas/TruncarTabelasDeletaveis` (`Classe.LimparMovimento.pas:242-359`) | Whitelist + `USER_TABLES`; `TRUNCATE` dinâmico, sem rollback; erros não interrompem lote. |
| 000014 | Tratar títulos financeiros — consulta/alteração/exclusão (`uViewMain.pas:1757+,2056+,1500-1526`) | `TClasseMovimentoFinanceiro` (`Classe.MovimentoFinanceiro.pas:199-568`) | DML com transações em alguns caminhos; erros internos podem não impedir commit. |
| 000015 | Excluir créditos — `btn_deletarCreditosClick` (`uViewMain.pas:1313-1355`) | `CarregarCreditosFinanceiro/ExcluirCreditosFinanceiro` (`Classe.MovimentoFinanceiro.pas:300-333,571-678`) | Sem filtro, `TRUNCATE` das tabelas inteiras, ignorando empresa; `TRUNCATE` não é revertido por rollback Oracle. |
| 000016 | Relatório de cadastros | Form `TuViewRelCadastros` (`unit_RelCadastros.pas:53-119`) tem `ShowReport/DesignReport`; **nenhum ponto de criação/chamada foi encontrado em `uViewMain` ou `.dpr`** | FastReport; `.fr3` esperado ausente e os exports PDF/XLSX não são acionados pelo código. |
| 000017 | E-mail de log — botão de teste e chamadas pós-operação (`uViewMain.pas:1485-1498`) | `TClasseEmailLogs.ConfigurarParametrosPadrao/EnviarLogOperacao` (`Classe.EmailLogs.pas:53-64,430+`) | SMTP com segredo hardcoded e dados de ambiente enviados a destinatários externos. |
| 000018 | Permissões — login e ação (`uViewlogin.pas:99-120`; `uViewMain.pas:3189-3231`) | `GerarListaUsuarios`, `AplicarPermissoesUsuario`, `ValidarPermissaoAcao` | Lista fixa de 9 usuários; 3 chamadas a `ValidarPermissaoAcao` mais o gate do menu cobrem poucos pontos. |

As entradas e a rastreabilidade estão em
`DOCUMENTACAO_OKF/05-FUNCIONALIDADES/FUNC-INDEX.md:18-37` e
`DOCUMENTACAO_OKF/13-MATRIZ-DE-RASTREABILIDADE/MATRIZ-FUNCIONALIDADES.md:16-35`.
As rotinas destrutivas não devem ser copiadas literalmente.

> **Atualização 2026-12-09:** a 000003 foi concluída como seleção explícita da
> empresa em memória (sem o estado global legado), e a parte de **consulta** da
> 000014 foi implementada somente leitura por empresa selecionada
> (`get_company_financial_movements`, primeiros 200 títulos por vencimento).
> Seguem faltantes as partes de escrita da 000014 e as demais funcionalidades
> destrutivas. Registro da entrega em
> `docs/plans/2026-12-09-company-selection-financial-readonly.md`.
>
> **Atualização 2026-12-10 (Issue #9):** a 000013 foi concluída em
> Movimento → Movimentação — análise protegidas/deletáveis, limpeza
> seletiva transacional (sem `TRUNCATE`) e o equivalente ao botão legado
> “Add Lista Protegida”: tabelas personalizadas adicionáveis/removíveis,
> validadas no backend e válidas só na sessão, sobre as 122 reservadas
> fixas (as 126 entradas legadas deduplicadas). O layout espelha o legado
> em duas listas lado a lado, com duplo clique movendo entre os lados
> (amarelo/azul, deletáveis em ordem decrescente de linhas); reservadas
> movidas para deletáveis ficam suspensas só na sessão e voltam à
> proteção integral ao reconectar. A escrita da 000014 também
> foi entregue em 2026-12-09/10 (Financeiro completo).
>
> **Atualização 2026-12-11 (Issue #11):** as FUNC 000004–000007 foram
> concluídas em **Empresas → Troca Empresa / Deleta Empresa** e em
> **Conexão Oracle → Objetos do banco**, com prévia read-only, confirmação,
> binds, transação única (rollback preservando o erro Oracle original) e
> auditoria local JSONL. Correções em relação ao legado: o CNPJ novo é
> validado com 14 dígitos e gravado na máscara canônica armazenada
> (comparação/existência somente por dígitos), com destino já existente
> bloqueado; o predicado contraditório de funcionários
> (`AND EMPRESA_ID IS NULL`, zero linhas) foi removido; a exclusão reassume
> a empresa padrão na mesma transação (sem substituta, é bloqueada) e
> preserva `CADASTROS`/`FUNCIONARIOS` como no legado; triggers/constraints
> são derivados do schema da sessão (não de usuário digitado), com a
> contrapartida ENABLE como reversão e resultado por objeto. Restam do
> legado: 000001 (login SOAP), 000016 (relatório FastReport), 000017
> (e-mail de log) e 000018 (permissões por ação).

## 6. Classes e métodos por responsabilidade

| Unit/classe | Métodos representativos | Papel atual | Destino conceitual |
|---|---|---|---|
| `uViewMain.pas` / `TViewMain` | `FormShow`, `ValidaAtivacaoProcedimentos`, `BtConectarClick`, `btn_deletandoEmpresasClick`, `btn_trocandoEmpresasClick`, `btn_analisarExcluirMovimentoClick`, `btn_processarFinanceiroClick`, `AplicarPermissoesUsuario` | 3.233 linhas de UI, estado global e orquestração | Presentation + adaptador fino; extrair casos de uso e estado explícito. |
| `uDataModule.pas` / `TDmModule` | `ConectarBd`, `DesconectarBd`, `StatusConectado` | Sessão `TOraSession`/`TOraTransaction` | Adapter/port de sessão Oracle. |
| `classe.BancoDados.pas` / `TClasseBancoDados` | `SetSQL`, `AddParam`, `ExecutarConsulta`, `ExecutarComando`, `IniciarTransacao`, `ConfirmarTransacao`, `CancelarTransacao` | Wrapper de query, data source e transação | Repositórios/query services e unidade de trabalho; retirar SQL arbitrário da camada UI. |
| `Api.Base.pas` / `TApi` | `Post`, `Get`, `GetFile`, `Put` | HTTP/SOAP; os métodos REST não têm uso efetivo identificado | Adapter SOAP de autenticação; não migrar métodos sem call sites. |
| `Classe.ConsultaEmpresa.pas` / `TConsultaEmpresa` | `CarregarConsultaEmpresa` | Lê `EMPRESAS/CIDADES` e preenche edits diretamente | Query service que retorna DTO de empresa; UI apenas renderiza. |
| `Classe.DBA.Oracle.pas` / `TClasseConsultaBD` | `CarregarVersaoOracle`, `CarregarSessoesAtivas`, `CarregarTablespace`, `CarregarUsuarios`, `ExecutarDropUser`, `ExecutarKillSession` | Leitura DBA e comandos administrativos | `CarregarUsuarios` e sessões portados como queries fixas; `DROP USER CASCADE` e `KILL SESSION` portados como commands nomeados, com confirmação, revalidação e auditoria. Criação de usuários segue fora. |
| `classe.ManagerTrocaEmpresas.pas` / `TManagerTrocaEmpresa` | `Gerar`, `GetScripts`, `Executar` | Gera SQL de troca lendo dicionário e executa script | Use case validado + operação auditável; não executar SQL dinâmico legado sem allowlist. |
| `classe.ManagerDeleteEmpresa.pas` / `TManagerDeleteEmpresa` | `Gerar`, `ValidarEmpresaPadrao`, `TransferirCadastros`, `TransferirFuncionarios` | Delete dinâmico e transferências | Use cases separados, com preflight, autorização e política explícita de transação. |
| `classe.uScriptGeneratorTriggers.pas` / `TScriptGeneratorTriggers` | `Gerar`, `GetScripts`, `Executar` | Gera `ALTER TRIGGER/CONSTRAINT ... DISABLE` | Operação DBA privilegiada com escopo allowlist e plano de restauração. |
| `Classe.LimparMovimento.pas` / `TClasseLimparMovimento` | `GerarListaTabelasProtegidas`, `CarregarTodasTabelasBanco`, `GerarListaTabelasDeletaveis`, `CarregarTabelasComDados`, `TruncarTabelasDeletaveis` | Whitelist, descoberta Oracle e TRUNCATE em lote | Serviço de preflight/preview separado da execução destrutiva. |
| `Classe.MovimentoFinanceiro.pas` / `TClasseMovimentoFinanceiro` | `CarregarMovimentoFinanceiro`, `AplicarAlteracoesEmLote`, `ExcluirRegistrosFinanceiro`, `CarregarCreditosFinanceiro`, `ExcluirCreditosFinanceiro` | Leitura e DML financeiro | Use cases por ação com transação testada, validação de escopo e auditoria. |
| `Classe.OracleExp.pas`, `Classe.OracleImp.pas` | `DetectarFerramentaOracle`, `LocalizarFerramenta`, `ExportarDados`, `ImportarDados`, `ExecutarComandoVisivel` | Lança `exp/imp/expdp/impdp` por `cmd.exe` | Adapter de processo com executável/argumentos separados, timeout e segredo fora da linha de comando. |
| `Classe.EmailLogs.pas` / `TClasseEmailLogs` | `ConfigurarParametrosPadrao`, `EnviarLogOperacao`, `EnviarLog` | SMTP e auditoria externa | Definir primeiro se e-mail permanece; segredos em configuração segura e log local redigido. |
| `Classe.ProgressHelper.pas` / `TProgressHelper` | `Start`, `Step`, `Finish`, `UpdateCaption` | Feedback de operações | Estado de progresso emitido pelo caso de uso para a UI. |
| `Classe.funcoes.pas` | `SIAC_CriptografarSenha`, `fnc_criar_menssagem`, validação/SQL utilitário | Helpers e compatibilidade SIAC | Migrar por função; não assumir que cifras ou helpers legados são seguros. |

## 7. Dependências e integrações efetivas

| Integração | Uso observado | Impacto para a migração |
|---|---|---|
| Oracle via ODAC/Devart no legado; `oracle`/ODPI-C no app novo | Sessão Direct no legado; pool Rust, prévia de produtos e módulo DBA no app novo | Conexão, leitura, `DROP USER CASCADE` e `KILL SESSION` protegido implementados; ainda é necessário validar grants e operação destrutiva em Oracle de teste autorizado. Criação de usuários segue fora. |
| SOAP `WebServiceSS.asmx` | Login `LoginTecnicoArqBase` | WSDL e contrato de runtime não disponíveis; parser atual usa busca textual no XML. |
| Oracle Data Pump/Export CLI | `exp`, `imp`, `expdp`, `impdp` por `cmd.exe` | Exige ferramentas Oracle instaladas, alias TNS e gestão segura de credenciais. |
| SMTP KingHost | E-mails de auditoria/teste | Segredo hardcoded e dados ambientais no conteúdo; decidir manter/remover/opt-in. |
| FastReport VCL | Relatório de cadastro | Template esperado está ausente; export PDF/XLSX sem chamada encontrada. |
| Design System SIAC VCL | Controles, cores, ícones, moldura, layouts DPI | Código só serve a VCL; portar conceitos/tokens para React ou nova UI, não importar os componentes diretamente. |

O `.dproj` define VCL/Win32 como plataforma padrão e adiciona
`..\DesignSystem` ao search path (`Fontes/SiacDBManager.dproj:4-12, 69-70`).
Embora enumere cerca de 150 pacotes, a documentação identifica ODAC, Indy e
FastReport como dependências efetivamente usadas e várias outras apenas como
ruído de IDE (`DOCUMENTACAO_OKF/11-DEPENDENCIAS-E-EXECUCAO/DEPENDENCIAS-EXTERNAS.md:19-33`).

## 8. Avaliação de stack

### Opções

| Opção | Aderência ao legado | Aderência ao objetivo de aprender Rust | Custo/risco |
|---|---|---|---|
| Delphi/VCL + ODAC | Maior reaproveitamento imediato de formas/controles e provider atual | Baixa; mantém a stack antiga | Dependências comerciais/internas e riscos legados continuam; não é uma migração de linguagem. |
| C#/.NET + WPF + provider Oracle | Alta para desktop Windows e Oracle; componentes visuais nativos | Baixa; abandona o objetivo Rust | Toda regra ainda precisa ser reimplementada; Design System VCL também precisa ser portado. |
| Rust + Tauri + React | Boa para a nova UI e arquitetura em camadas; compatível com o objetivo de estudo | Alta | A conexão read-only foi comprovada; distribuição do Oracle Client e operações de negócio ainda exigem validação. |
| Go + Wails | Possível para Windows/Oracle por adapters externos | Nenhuma vantagem dada a preferência informada | Plano `17-MIGRACAO-GO` está marcado como proposta histórica; não é a stack escolhida. |

### Recomendação proposta

**Manter Rust + Tauri + React**, pois o objetivo confirmado é estudar Rust,
aprender uma stack nova e evoluir profissionalmente. A evidência não justifica
trocar para Go; a opção .NET/WPF é a alternativa caso o critério mude para
reduzir atrito Windows/Oracle.

O **spike read-only** comprovou conexão e consulta limitada de produtos no
Oracle 19.3 usando Rust/ODPI-C. Ainda é necessário validar a instalação e
distribuição do Oracle Client em outras estações e testar schemas/versões
adicionais autorizados. Se o driver não for viável no ambiente de distribuição,
reabrir a decisão com .NET/WPF. Não usar SQLite como substituto do banco Oracle.
Manter SQLite somente para dados locais de suporte aprovados para o produto.

## 9. Arquitetura alvo sem alterar a stack

```text
React/VCL-token translation
  -> Tauri commands tipados
  -> Application use cases (auth, company, DBA, finance, maintenance)
  -> Domain rules (empresa, período, autorização, escopo)
  -> Ports
       -> Oracle adapter (`oracle`/ODPI-C; conexão e preview read-only validados)
       -> SOAP auth adapter (WSDL por obter)
       -> Data Pump process adapter
       -> relatório / auditoria local ou notificação aprovada
```

- Substituir globais Delphi por estado de sessão explícito e serializável.
- Separar consultas DBA read-only de comandos privilegiados.
- Centralizar autorização por ação; o legado contém lista local de usuários e
  lacunas de verificação.
- Substituir montagem dinâmica de identificadores por allowlists validadas e
  preview estruturado. Valores continuam bindados; nomes de tabela/coluna não
  podem ser aceitos livremente do frontend.
- Em Oracle, DDL como `TRUNCATE`/`DROP` não deve ser apresentado como rollback
  transacional. Exigir escopo, confirmação informada, auditoria e recuperação
  antes da implementação.
- Executar ferramentas externas sem shell interpolado e sem senha na linha de
  comando, preview ou log.
- Traduzir o Design System SIAC (Segoe UI, paleta, ações primária/secundária/
  perigo, labels, keyboard focus e escala) para tokens React. O guia VCL usa
  referência 96 DPI e valida 96/120/144 DPI; preservar a intenção visual e os
  estados, não copiar dimensões cegamente para WebView.

## 10. Sequência recomendada

1. **Fechar contratos e ambiente:** grants, WSDL/login, ferramentas Data Pump e
   política de autorização/segredos.
2. **Concluído parcialmente — spike Rust/Oracle read-only:** conexão, versão e
   consulta limitada a produtos testadas; validar instalação do client em outra
   estação e schema além das colunas usadas no preview.
3. **Autenticação e sessão:** validar contrato SOAP, separar identidade de
   autorização e eliminar allowlist no cliente.
4. **Parcialmente concluído — Oracle:** conexão, prévia de produtos, empresas e
   painel DBA de usuários/sessões, incluindo KILL por sessão; outras operações
   de negócio ainda não foram migradas.
5. **Operações reversíveis/auditáveis:** alterações financeiras com teste de
   transação e confirmação de escopo.
6. **Destrutivas por decisão explícita:** `DROP USER CASCADE` e KILL por sessão
   implementados com confirmação, validação e auditoria; TRUNCATE, troca de
   empresa, desativação de constraints e importação Data Pump seguem com
   requisitos, permissões, preflight, testes e plano de recuperação próprios.
7. **Relatório/e-mail:** obter o `.fr3` correto e decidir se e-mail de ambiente
   continuará existindo; não reaproveitar os segredos hardcoded.

## 11. Decisões ainda necessárias

- Oracle real de teste, versão, client/grants e proprietário do ambiente.
- WSDL/contrato autorizado para `LoginTecnicoArqBase`.
- Confirmar quais dos 18 FUNC entram no produto; fluxo de conversão não apareceu
  nos fontes atuais.
- Política de autorização (papéis/ações) e quais operações destrutivas ficam
  disponíveis a cada perfil.
- Manter ou remover e-mail externo; fonte de credenciais e retenção dos logs.
- Localizar o `.fr3` correto e validar layout com usuário.
- Definir se a aparência será uma tradução do Design System SIAC ou uma nova
  interface mantendo apenas os tokens visuais.

### Fontes principais

- `Fontes/SiacDBManager.dpr`, `Fontes/uViewMain.pas/.dfm`,
  `Fontes/uDataModule.pas`, classes `Classe.*`/`classe.*`.
- `DOCUMENTACAO_OKF/05-FUNCIONALIDADES/FUNC-INDEX.md`,
  `09-INTERFACES-VISUAIS/FORMULARIOS/`,
  `13-MATRIZ-DE-RASTREABILIDADE/`.
- `DesignSystem/AGENTS.md`, `DesignSystem/LEIA-ME.md` e units
  `Siac.DesignSystem.*`.
- `NewSiacDbManager/docs/architecture.md`,
  `NewSiacDbManager/src-tauri/Cargo.toml`.
