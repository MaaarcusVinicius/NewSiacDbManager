# Desenho: Backup e Restauração

**Status:** aprovado pelo usuário e pela arbitragem multi-revisor.

## Entendimento confirmado

- Criar uma entrada principal **Backup e Restauração**, com ícone temático, e uma página com abas internas **Exportar** e **Restaurar**.
- Migrar as funcionalidades de `uViewOracleEXP.pas`, `Classe.OracleExp.pas`, `uViewOracleIMP.pas` e `Classe.OracleImp.pas`, consultados somente como referência.
- Operar apenas no banco da conexão Oracle ativa. A conexão atualmente suportada é direta por IPv4, porta `1521` e serviço `ORCL`; não haverá seletor TNS.
- Suportar os modos clássicos `exp`/`imp` e Data Pump `expdp`/`impdp`, quando os executáveis forem detectados. Os modos clássicos serão identificados como legados e não terão compatibilidade presumida entre versões.
- Redigitar a senha em cada operação. Ela não pode aparecer em argumentos, comandos apresentados ao usuário, eventos, logs ou arquivos temporários.
- Manter a interface responsiva e permitir iniciar múltiplos jobs gerenciados, com limite de dois simultâneos.
- Usar caminho local nos modos clássicos e um objeto `DIRECTORY` do Oracle para o dump e log do Data Pump. Não haverá transferência automática entre o computador e o servidor.
- Não substituir arquivos de dump por padrão. Na restauração, a opção Data Pump `TABLE_EXISTS_ACTION=REPLACE` será explícita e confirmada.

## Referência funcional do legado

### Exportação

- O usuário Oracle conectado aparece primeiro na lista de schemas. A lista herdada consulta `DBA_USERS`, exclui tablespaces `SYSTEM` e `SYSAUX` e filtra `USER_ID` entre 100 e 700.
- O escopo pode ser o schema inteiro ou uma lista customizada de tabelas. A lista permite adicionar itens individualmente, colar vários nomes, remover itens e evitar duplicatas.
- A opção `TABLES` é comum aos dois modos; `EXCLUDE` só é aplicável ao Data Pump.
- A exportação clássica usa arquivo e log locais. Os parâmetros herdados incluem `GRANTS=Y`, `ROWS=Y`, `STATISTICS=NONE`, `INDEXES=N` e `CONSTRAINTS=N`.
- O Data Pump escreve dump e logfile em um `DIRECTORY` do servidor. Os parâmetros herdados excluem estatísticas, índices e constraints.
- A interface destacará antes de executar que esses parâmetros não geram uma cópia completa do schema nem um backup físico/RMAN.

### Restauração

- A operação recebe schema de origem, schema de destino, modo/format do dump e escopo de tabelas.
- A escolha explícita entre modo clássico e Data Pump define o formato/utilitário; não há exportação ou importação de SQL script nesta migração.
- O Data Pump usa `REMAP_SCHEMA` e permite selecionar `TABLE_EXISTS_ACTION=REPLACE` somente por ação explícita.
- O modo clássico preserva `IGNORE=YES`, `COMMIT=NO`, `GRANTS=YES`, `ROWS=YES`, `INDEXES=NO` e `CONSTRAINTS=NO`.
- A confirmação da importação clássica informa que tabelas existentes podem receber linhas, repetições podem duplicar dados e falhas podem deixar commits parciais. O app não promete rollback integral.
- A extensão `.DMP` não identifica o formato. A pessoa selecionará explicitamente o formato/ferramenta de origem.

## Interface

- `AppShell` adiciona **Backup e Restauração** como rota de nível principal; não altera o plugin `Default-Marcus`.
- A página mantém visível o resumo da conexão usada na operação. Cada job exibe seu próprio alvo fixado: usuário, host, porta/serviço, schema/tabelas, modo e destino.
- Exportação e restauração são abas internas. Campos e seletores são específicos ao modo: arquivo local para `exp/imp`; objeto `DIRECTORY` e nome de arquivo para `expdp/impdp`.
- A lista de diretórios Oracle é informativa: a presença do objeto não prova grants `READ`/`WRITE` nem acesso do processo Oracle ao filesystem.
- Quando uma nova importação se sobrepuser a um job de importação existente no mesmo alvo/schema/tabelas, a interface explica a sobreposição e oferece **Voltar** ou **Iniciar mesmo assim**. Escopos de exclusão que não permitam determinar a interseção serão tratados conservadoramente como sobrepostos.
- A escolha do formato do dump, a substituição de tabelas no banco e a sobrescrita de arquivo são controles distintos. A confirmação apresenta explicitamente o alvo e as tabelas afetadas; substituição Data Pump informa que as tabelas existentes serão descartadas e recriadas.
- O progresso é apresentado por etapa quando não há percentual confiável. Diagnósticos Oracle e saída relevante possuem ação **Copiar diagnóstico**.
- Cores, tipografia, superfícies e estados usam os tokens do tema atual. Tabelas usam `src/components/ui/data-grid.tsx`.

## Arquitetura e fluxo

1. React acessa o backend somente por comandos Tauri nomeados em `src/infrastructure/tauri/commands.ts` e eventos tipados em `events.ts`.
2. O backend Rust é responsável por validar requests, descobrir ferramentas, consultar schemas/diretórios com SQL fixo, criar processos, manter jobs e emitir estados.
3. Cada conexão Oracle ganha uma geração/identificador e metadados não secretos. No início, Rust compara a geração esperada, captura usuário/IP/serviço e cria um snapshot imutável do alvo. Se uma etapa do job consultar Oracle, snapshot e pool correspondente devem ser obtidos atomicamente sob o mesmo gate. O processo usa o endpoint direto suportado `//IPv4:1521/ORCL`. Uma troca posterior da conexão não redireciona jobs existentes.
4. O comando de início retorna rapidamente um `jobId`; cada processo é independente e a aplicação aceita no máximo dois jobs ativos. O registry conserva os 50 estados terminais mais recentes, sem remover jobs ativos ou não confirmados; IDs são monotônicos e a contagem ativa não percorre histórico ilimitado. Eventos incluem `jobId` e sequência crescente; o estado atual pode ser consultado novamente ao entrar na página, evitando perda de estado após navegação ou corrida de inscrição.
5. Os processos são criados diretamente pelo backend, com executável e argumentos separados. Não usar `cmd.exe`, shell ou SQL arbitrário enviado pelo React.
6. A senha é redigitada, mantida em memória protegida e entregue somente após banner e prompt exatos do utilitário correspondente via transporte stdin/terminal validado. Um prompt ambíguo nunca recebe a senha. É proibido fallback que coloque segredo em argumentos, preview ou arquivos.
7. Processos usam uma barreira de início/cancelamento: cancelamento antes do ponto de início impede `ResumeThread`; após o início, cancelamento local é best-effort e só é confirmado depois de o cliente terminar.
8. A captura em memória e os eventos de saída são limitados. stdout/stderr redigidos são spooled em transcript local por job, no diretório de logs do app; transcripts ficam limitados aos jobs recentes retidos. A auditoria local continua contendo somente metadados sanitizados, nunca senha, linha de comando com segredo ou linhas de dados.
9. Logs Oracle nativos seguem o filesystem do modo: clássicos no computador e Data Pump no `DIRECTORY` do servidor. O transcript local guarda a saída do utilitário após redação de segredos; a UI avisa se o transcript foi limitado e mantém o caminho do logfile Oracle.
10. Cancelamento de `exp`/`imp` encerra e aguarda o processo local; arquivos/alterações parciais são informados. Para Data Pump, o backend tenta `KILL_JOB` e espera evidência do término remoto. Enviar o cancelamento não é prova de que o job Oracle parou.
11. Estados terminais confirmados são `success`, `completed_with_warnings`, `failed` e `cancelled_confirmed`. `outcome_unconfirmed` permanece ativo e reconciliável: uma consulta posterior pode confirmar `running` ou um estado terminal. A vaga só é liberada quando um estado terminal for confirmado. Sucesso exige código/saída final reconhecidos para o executável e versão validados; padrões não reconhecidos não serão convertidos em sucesso genérico.
12. Ao fechar o app com jobs ativos, a confirmação informa quantos existem e pede cancelamento. O app aguarda confirmação. Se um job Data Pump permanecer incerto, o usuário pode voltar ao app ou escolher explicitamente **Fechar mesmo assim**, após aviso de que o job pode continuar no servidor.

## Gates de segurança e compatibilidade

- Detectar cada executável separadamente. Modo ausente fica indisponível com explicação; não instalar utilitários automaticamente.
- Antes de habilitar o fluxo de credenciais, validar cada executável instalado no POC: reconhecer o prompt; enviar senha válida/inválida sem eco; provar ausência do segredo em argumentos, saída, arquivos e logs; cobrir timeout e cancelamento.
- A matriz de compatibilidade deve conter somente combinações de cliente/ferramenta e servidor realmente verificadas. `exp`/`imp` são legados; não alegar suporte para versões que não tenham sido testadas ou não sejam suportadas pela Oracle.
- Se um executável não passar o POC, mantê-lo desabilitado. Não substituir silenciosamente o mecanismo por senha em linha de comando.
- Erros Oracle preservam código e mensagem original retornados pelo driver ou exibidos pelo utilitário. Diagnósticos não são truncados nem substituídos por uma mensagem de sucesso/falha genérica.

## Verificação

- Vitest: navegação, conexão ausente, modos disponíveis, filtros/lista de tabelas, campos de destino local/remoto, avisos e confirmações, sobreposição, dois jobs simultâneos, evento fora de ordem, estados/cancelamento e cópia de diagnóstico.
- Rust: validação de identificadores unquoted com início `A-Z`, snapshot/generation, construção de argumentos, detecção de executáveis, ausência de senha na linha de comando/saída/logs, reconciliação de `outcome_unconfirmed`, sequência de eventos, limite ativo e retenção dos 50 estados terminais mais recentes.
- Executável falso: testar prompt específico por utilitário, falso positivo, senha ecoada inteira/parcial, escrita cancelável, saída longa, limites de memória/canal, transcript redigido, timeout, cancelamento antes/depois do início e encerramento de descendentes sem Oracle.
- Integração: somente em Oracle autorizado e isolado; verificar um utilitário de cada modo, permissões e diretórios, credenciais válidas/inválidas, arquivos compatíveis, destino vazio/existente, repetição, `REPLACE` e falhas/cancelamento.
- Se não houver ambiente Oracle/utilitário autorizado disponível, registrar explicitamente o gate não verificado; não afirmar compatibilidade real.

## Decision log

| ID | Decisão | Alternativas consideradas | Fundamentação |
|---|---|---|---|
| D1 | Uma rota principal com abas internas Exportar/Restaurar. | Duas entradas separadas na sidebar. | Mantém o contexto do banco num só lugar; escolha confirmada pelo usuário. |
| D2 | Migrar os quatro modos, mas habilitar somente ferramentas instaladas e identificá-las por capacidade. | Apenas Data Pump; instalar ferramentas automaticamente. | Preserva a funcionalidade solicitada sem prometer binários ausentes; classic é legado e a compatibilidade será verificada. |
| D3 | Usar somente o endpoint da conexão ativa direta IPv4/1521/ORCL, fixado por job no backend. | Seletor de alias TNS; aceitar alvo enviado livremente pelo frontend. | Corresponde ao app atual e evita divergência entre sessão conectada e processo CLI. |
| D4 | Redigitar senha por operação e entregar pelo prompt interativo validado via ConPTY/stdin. | Manter senha; senha em argv/arquivo; Oracle Wallet obrigatório. | Escolha confirmada; nunca expor segredo em argv/log/preview/arquivo. POC é gate. |
| D5 | Arquivos locais em `exp/imp`; `DIRECTORY` server-side em `expdp/impdp`; sem transferência automática. | Tratar caminhos como equivalentes; transferir dump automaticamente. | Semântica real dos utilitários e resposta confirmada pelo usuário. |
| D6 | Jobs gerenciados no app, independentes e limitados a dois simultâneos, com estados recuperáveis. | CMD destacado; fila de um job; número ilimitado. | O usuário escolheu job manager e confirmou limite dois. |
| D7 | Snapshot imutável da conexão por job e visível na UI; troca posterior não redireciona o processo. | Bloquear toda conexão até todos os jobs terminarem; usar conexão global mutável. | Preserva execução independente sem misturar destinos. |
| D8 | Preservar flags legadas de exportação/importação e avisar seus efeitos antes de executar. | Remover flags ou alterar silenciosamente resultado. | Requisito de paridade confirmado; transparência mitiga risco de falsa expectativa. |
| D9 | REPLACE no banco exige escolha explícita; sobrescrever dump é controle separado e desligado por padrão. | Substituir automaticamente. | Evita perda acidental e diferencia banco de filesystem. |
| D10 | Cancelamento Data Pump só é confirmado com prova de término remoto; fechamento incerto exige aviso e escolha explícita. | Marcar cancelado ao fechar o processo local. | Evita falsa confirmação; política de fechamento confirmada pelo usuário. |
| D11 | Status distingue sucesso, warnings, falha, cancelado e resultado incerto; sucesso depende de evidência por ferramenta/versão. | Usar somente exit code ou mensagem genérica. | Previne “sucesso” enganoso e preserva diagnóstico Oracle original. |
| D12 | Se houver interseção de imports no mesmo alvo, avisar e permitir voltar ou prosseguir explicitamente. | Permitir sobreposição silenciosa ou bloquear sempre. | Transparência mantém flexibilidade sem esconder risco. |
| D13 | `outcome_unconfirmed` é ativo e reconciliável; só resultado confirmado libera vaga. O registry conserva até 50 terminais recentes. | Tratar como final, liberar vaga sem evidência ou manter histórico ilimitado. | Evita tanto sobrecarga por falsa liberação quanto bloqueio permanente sem caminho de reconciliação/histórico ilimitado. |
| D14 | Identificador Oracle unquoted deve começar por `A-Z`; o restante usa a allowlist definida. `JobEvent` redige diagnóstico em `Debug`, mas preserva o texto original em JSON. | Aceitar qualquer posição inicial ou redigir o diagnóstico serializado. | Evita identificadores inválidos e protege logs acidentais sem violar a preservação do erro Oracle. |
| D15 | Representar exportação e importação como variantes tipadas, com schema de origem/destino e destino de dump compatível com modo local/Data Pump. O modo determina o formato; não oferecer SQL script. | Request genérico com um schema, filename simples e formato independente. | O contrato deve impedir combinações inválidas e preservar a semântica local/server-side já confirmada. |
| D16 | Usar prompt específico por utilitário, escrita cancelável, canal/output preview limitados e transcript local redigido por job. | Buscar qualquer `password:`; guardar stdout/stderr integralmente em RAM. | Evita senha enviada por falso positivo, bloqueio durante write e crescimento de memória; transcripts mantêm saída operacional sem senha. |

## Arbitragem

**Disposition: APPROVED.** Skeptic/Challenger, Constraint Guardian e User Advocate tiveram suas objeções aceitas e resolvidas no desenho. Não há objeções de design abertas; os POC, a matriz de compatibilidade e a integração autorizada permanecem gates de implementação/validação.
