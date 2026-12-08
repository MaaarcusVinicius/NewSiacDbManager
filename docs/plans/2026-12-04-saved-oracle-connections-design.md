# Desenho: conexões Oracle salvas

**Status:** implementado e validado; desenho aprovado pelo usuário e pela arbitragem multi-revisor.

## Entendimento confirmado

- Acrescentar ação explícita **Salvar conexão** na tela atual do Oracle.
- Persistir usuário, senha e IPv4 no SQLite local do aplicativo.
- A senha deve ficar protegida por Windows DPAPI, vinculada ao usuário Windows atual; nunca em texto puro.
- Mostrar a lista local de conexões. Selecionar uma conexão preenche usuário/IP e inicia a conexão automaticamente.
- A senha salva não deve voltar ao React/WebView; o backend a descriptografa e conecta.
- Chave única lógica: usuário + IPv4. Salvar novamente essa combinação atualiza a credencial existente.
- Cada conexão salva pode ser removida com confirmação.
- Salvar é independente de conectar; o usuário decide explicitamente quando salvar.

## Estado atual relevante

- Tauri 2, React/TypeScript e Rust; aplicação Windows local.
- SQLite SQLx em `app_local_data_dir`, atualmente aberto por `SqliteDiagnosticsRepository`.
- Migração atual `src-tauri/migrations/20261203000000_foundation.sql` não cria tabelas de produto.
- A conexão manual passa do frontend ao backend via `connect_oracle`; após conectar, o input de senha é limpo.
- O pool Oracle existe somente em memória e recebe `OracleCredentials`.

## Desenho técnico proposto

1. Nova migração cria `saved_oracle_connections` com ID, username preservado exatamente como digitado, IPv4 canônico, senha DPAPI cifrada em BLOB, versão do formato criptográfico e timestamps. Índice único binário em `(username, server_ip)`; case e whitespace não serão alterados pelo repositório.
2. Implementar proteção DPAPI por usuário Windows usando as APIs `CryptProtectData`/`CryptUnprotectData` com `CRYPTPROTECT_UI_FORBIDDEN`. Não usar escopo de máquina nem fallback em texto puro. Falhas de decrypt impedem a conexão e afetam somente essa entrada.
3. Reutilizar um único pool SQLite local e executar migrations antes de publicar os commands. Diagnóstico e repositório de conexões usam o mesmo pool; quando SQLite não inicializar, conexões Oracle manuais continuam disponíveis, mas salvar/listar retorna erro seguro.
4. Commands tipados: listar resumos (sem senha/blob), salvar/atualizar, conectar por ID (decrypt + `OracleService::connect` dentro do Rust) e remover por ID. Um gate no backend serializa conectar-por-ID/remover; o repositório Oracle serializa troca de pool; uma conexão falha mantém o pool atual. Cada tentativa tem timeout finito configurado via Easy Connect/Oracle Client (`connect_timeout=30sec`, `transport_connect_timeout=10sec`, sem retry automático).
5. UI: botão **Salvar conexão** exige usuário, senha e IPv4 válidos; a área **Conexões salvas** lista cada entrada como uma ação explícita “Conectar como USUÁRIO — IP do servidor IP” com lixeira independente. Clicar na ação preenche usuário/IP e conecta automaticamente; a senha mostra apenas estado protegido. Enquanto conecta, desabilitar novas conexões e remoção. Remoção exige confirmação.
6. Erros de persistência/DPAPI/conexão têm códigos seguros, não registram credenciais e mantêm o registro em caso de falha de conexão.

## Riscos e limites

- DPAPI protege o arquivo contra leitura por outra conta Windows/computador, mas malware executado sob a mesma conta pode solicitar descriptografia. A pasta SQLite usa a ACL padrão do perfil do usuário Windows; não há cofre compartilhado entre usuários.
- Alteração/reinstalação do perfil Windows pode tornar o BLOB irrecuperável; comportamento esperado é informar que a senha salva não pode ser aberta, permitir removê-la e pedir que a pessoa informe/salve novamente.
- O segredo pode existir transitoriamente em memória ao ser digitado/conectado; limpar campos após salvar/tentar conectar, não registrar em logs nem devolver pela listagem.
- A remoção exclui o registro e o blob lógico do banco; a confirmação informa que não encerra uma sessão Oracle existente e não promete apagamento forense de páginas livres do arquivo.
- Assumir até 100 conexões; upsert transacional, índice `UNIQUE` e busy-timeout protegem de duplicidade/contenda normal do SQLite, inclusive entre processos. Cada processo mantém seu próprio pool Oracle; contenda SQLite além do timeout falha de forma segura.
- Username é preservado exatamente como digitado (case-sensitive e sem trim automático); IPv4 é parseado e salvo em forma canônica. O endpoint atual é fixo `//IP:1521/ORCL`.
- Connect iniciado por entrada salva desabilita novas seleções/remoção até concluir; o backend serializa troca de pool, preserva a sessão atual se um novo connect falhar e aplica timeout finito.
- Após salvar, a senha digitada é limpa e uma confirmação explícita diz que a credencial foi salva sem iniciar conexão. Em falha ao conectar usando uma entrada salva, informar que a entrada foi mantida.
- Se DPAPI falhar, não mostrar estado de senha disponível: informar que a credencial não pode ser lida neste perfil Windows e orientar a reintroduzir e salvar a senha; manter possível remover o registro.

## Decision log

| Decisão | Alternativa | Resolução |
|---|---|---|
| DPAPI cifrado dentro do SQLite | Credential Manager separado ou texto puro | DPAPI foi escolhido e confirmado: atende ao requisito de usar a base interna sem guardar senha legível. Texto puro rejeitado. |
| Backend conecta por ID | Retornar senha descriptografada para preencher o input | Backend-only confirmado para evitar expor senha salva ao WebView. |
| Upsert por usuário + IP | Criar duplicatas ou exigir alias | Atualizar entrada existente foi confirmado. |
| Remover conexão salva | Nunca permitir remover | Remoção com confirmação foi confirmada. |
| Selecionar conexão inicia login | Preencher sem conectar | Conectar imediatamente foi confirmado. |
| Username preservado como digitado | Normalizar para uppercase/trim | Preservar exatamente evita colisões com identificadores Oracle case-sensitive; IPv4 é canônico. |
| Timeout Oracle fixo | Conexão sem limite | Easy Connect usa `connect_timeout=30sec`, `transport_connect_timeout=10sec` e não repete automaticamente. |

## Revisão 3 — User Advocate

| Objeção | Disposição | Mitigação incorporada |
|---|---|---|
| Selecionar pode parecer apenas destacar, não conectar. | Aceita | Label explícito “Conectar a uma conexão salva”; cada opção tem texto “Conectar como USUÁRIO — IP do servidor IP”. |
| DPAPI falha poderia parecer senha disponível. | Aceita | Estado distinto de credencial ilegível; erro explica que é necessário informar e salvar a senha novamente; a entrada permanece removível. |
| Salvar pode parecer que iniciou conexão. | Aceita | Após salvar, limpar senha e confirmar “Conexão salva; nenhuma conexão foi iniciada”. |
| Remoção poderia parecer revogar sessão ativa. | Aceita | Modal informa que remove só a credencial salva neste computador e não encerra sessão Oracle ativa. |
| Falha de login poderia parecer remoção da entrada. | Aceita | Mostrar “Não foi possível conectar; a conexão salva foi mantida”. |
| `USER — IP` é pouco claro ou a seleção pode ser acidental. | Aceita | Apresentar ações explícitas “Conectar como USUÁRIO — IP do servidor IP”; a lixeira é independente e não tenta conectar. |
| DPAPI failure poderia manter falso estado “senha salva”. | Aceita | Apresentar estado de credencial ilegível e pedir para reintroduzir/salvar senha, sem apagar opção automaticamente. |
| Salvar poderia parecer que conectou. | Aceita | Toast confirma explicitamente que salvou, mas não iniciou conexão. |

## Revisão 4 — Integrator / Arbiter

**Disposition: APPROVED.** As objeções dos três revisores foram resolvidas pelas mitigações registradas; nenhum bloqueio permanece.

## Referência técnica consultada

- Oracle Net Services 19c, parâmetros de Easy Connect/timeout: https://docs.oracle.com/pls/topic/lookup?ctx=en/database/oracle-data-access-components/19.3/odpnt&id=NETAG008

## Revisão 2 — Constraint Guardian

| Objeção | Disposição | Mitigação incorporada |
|---|---|---|
| DPAPI depende do perfil Windows e não oferece recuperação pelo app. | Aceita | BLOB incompatível/irrecuperável falha fechado; pedir nova senha e permitir remover o registro. O produto não promete sincronização/roaming entre perfis ou máquinas. |
| DPAPI não cifra username/IP e a pasta SQLite precisa ser privada. | Aceita | Usar `app_local_data_dir` dentro do perfil Windows do usuário, confiar na ACL padrão do perfil e não criar base compartilhada; documentar que username/IP são metadados visíveis a quem lê esse arquivo. |
| Connect concorrente ou falho pode trocar pool incorretamente ou bloquear ações. | Aceita | Back-end serializa trocas de pool; o pool anterior fica ativo até uma nova conexão ter sucesso; UI bloqueia novas seleções durante o connect. Implementação deve verificar e configurar timeout finito suportado pelo driver/Oracle Client. |
| SQLite pool/migration/contenda não estavam definidos. | Aceita | Compartilhar uma única `SqlitePool`, migrar antes de expor commands, upsert transacional e `UNIQUE` no schema; configurar busy timeout. Operação normal assume um processo aberto por perfil. |
| Case normalization pode conflitar com usuários Oracle quoted/case-sensitive. | Aceita | Preservar username exatamente como digitado e usar identidade binária para unicidade; não converter case nem remover whitespace. |
| Deletion/zeroization não é apagamento forense e terceiros podem guardar cópias em OCI/Tauri/SQLite/WAL. | Aceita | Zerar apenas buffers sob controle do app; não alegar zeroização completa. Remoção apaga o registro lógico; documentar que não garante apagamento forense nem desconecta sessão Oracle em andamento. |
| O escopo não estabelece suporte a bases grandes. | Aceita | Recurso local para usuário individual e lista modesta (assumir até 100 conexões), com limites de tamanho de usuário, IP e blob e validação no backend. |

## Revisão 1 — Skeptic / Challenger

| Objeção | Disposição | Mitigação incorporada |
|---|---|---|
| Conexões concorrentes poderiam substituir estado de forma inesperada. | Aceita | Desabilitar seleção/ações enquanto há conexão em andamento e serializar connect/swap do pool no backend. |
| Remover uma conexão enquanto o connect está em andamento poderia deixar sessão aberta. | Aceita | Desabilitar remoção durante o connect. A confirmação de remoção esclarecerá que remove apenas a credencial salva e não desconecta uma sessão Oracle já autenticada. |
| Usuário + IP podem não identificar serviço/porta. | Resolvida pelo contrato atual | Esta versão fixa `//IPv4:1521/ORCL`; o serviço/porta não são variáveis. Se forem configuráveis futuramente, devem entrar na chave/estrutura antes de expor a mudança. |
| DPAPI protege em repouso, não contra processo malicioso sob o mesmo usuário nem contra memória inspecionada. | Aceita | Documentar o limite; usar DPAPI por usuário e limpar/zerar buffers temporários onde suportado. Não prometer proteção contra malware da mesma conta. |
| Erros OCI/DPAPI podem vazar segredos. | Aceita | Mapear falhas para códigos estáticos; não logar exceções Oracle/DPAPI, senhas, BLOBs ou connect descriptors; testar que mensagens IPC/logs não contêm o segredo. |
| Pools separados/migrações concorrentes podem gerar `SQLITE_BUSY`. | Aceita | Compartilhar o pool SQLite já aberto e migrado uma vez no startup. Upsert atômico e índice `UNIQUE` no banco. |
| Perfil Windows perdido ou BLOB inválido pode tornar uma senha inacessível. | Aceita | Guardar `protection_version`; listagem continua sem decrypt. Só a conexão afetada falha com mensagem segura; permitir remover a entrada. Sem fallback em plaintext. |
| Remover credencial pode ser confundido com revogar sessão Oracle. | Aceita | Confirmação diz explicitamente que apenas remove a conexão salva; sessão existente não é encerrada. Falha de login mantém entrada, mas avisa que a senha salva pode estar desatualizada. |
