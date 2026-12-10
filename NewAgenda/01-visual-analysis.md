# 01 — Análise visual (capturas de tela)

> **Fonte:** `C:\SiacDBManager\Agenda\ScreenShot\` (11 arquivos).
> **Método:** leitura direta das imagens + conferência dos `.dfm`/`.pas` citados em
> `C:\SiacDBManager\Agenda\fontes\`. As imagens são evidência complementar: nenhuma regra
> de negócio foi deduzida apenas da aparência (ver `02-functional-analysis.md`).
> **Privacidade:** nomes/telefones de exemplo são resumidos genericamente; senhas
> **não** são transcritas. Na imagem da configuração do servidor, a senha da
> "Configuração Atual" aparece em texto claro na captura original — o valor é
> omitido nesta documentação.
> **Estado:** concluída em 2026-12-09 para as 11 imagens disponíveis.

## 1. Mapa tela → imagem → unit Delphi

| # | Arquivo de imagem | Tela (título visível) | Unit Delphi (`Agenda\fontes\`) |
|---|---|---|---|
| 1 | `Home.png` | SIAC AGENDAMENTO (principal) | `unit_principal.dfm` (`form_Principal`) |
| 2 | `CONSULTA ATENDAMENTOS.png` | Consulta de agendamentos (preenchida) | `unit_agenda.dfm` (`form_agenda`) |
| 3 | `tela de consulta agendamentos.png` | Consulta de agendamentos (estado inicial) | `unit_agenda.dfm` (`form_agenda`) |
| 4 | `visão do cadastro do agendamento.png` | Novo agendamento — wizard 1-2-3 | `unit_agendamento.dfm` (`form_agendamento`) |
| 5 | `cadastros de agendamentos.png` | Agendamento para o Profissional (escolha de horário) | `unit_agendamento_consulta.dfm` (`form_agendamento_consulta`) |
| 6 | `cadastro de cliente.png` | CADASTRO DE CLIENTES | `unit_cliente_cadastro.dfm` |
| 7 | `consulta clientes.png` | CONSULTA CLIENTES | `unit_cliente_consulta.dfm` |
| 8 | `cadastro de profissionais.png` | CADASTRO PROFISSIONAIS | `unit_profissionais.dfm` |
| 9 | `cadastro usuario.png` | CADASTRO USUÁRIOS | `unit_usuario_cadastro.dfm` |
| 10 | `Consulta usuarios.png` | CONSULTA USUÁRIOS | `unit_usuario_consulta.dfm` |
| 11 | `configuração do servidor.png` | Configuração de Servidor | `unit_configurarServidor.dfm` |

**Telas sem captura** (lacuna registrada — comportamento só pelos fontes):
`unit_login` (login) e os relatórios (`unit_relatorios`,
`unit_relatorio_agendamento_periodo`, `unit_relatorio_agendamento_cliente`,
`unit_relatorio_agendamento_profissional`). Não há imagem de login nem de
relatórios no diretório.

## 2. O trio "agendamento" são 3 telas distintas em cadeia

Os nomes dos arquivos induzem confusão; o fluxo confirmado nos fontes é:

```text
Home (ícone agenda, unit_principal)
  → form_agenda (consulta)                imagens 2 e 3 — MESMA tela, dois estados
    → "Novo Agendamento" → form_agendamento (wizard 1-2-3)   imagem 4
      → ícone do passo 2 → form_agendamento_consulta        imagem 5 (escolha de horário)
      → ícone do passo 3 → form_cliente_consulta (seletora) imagem 7
```

- `CONSULTA ATENDAMENTOS.png` e `tela de consulta agendamentos.png` são o mesmo
  `form_agenda`: a segunda é o estado inicial (recorte justo, grade vazia); a
  primeira mostra filtros preenchidos, grade populada e a moldura da janela
  principal. **Não são telas diferentes.**
- `cadastros de agendamentos.png` **não** é a consulta: é o submodal de escolha
  de data/hora (`form_agendamento_consulta`), apesar do nome do arquivo.
- Inconsistência visível na imagem 2: a data do filtro (`09/12/2026`) não
  corresponde às datas das linhas (2025) e o profissional do combo não restringe
  a grade (vários profissionais listados). Apenas o texto de Cliente "casa" com
  as linhas. A causa está nos fontes (ver `02-functional-analysis.md`), não na
  aparência.

## 3. Telas detalhadas

### 3.1 Home — `Home.png` → `unit_principal.dfm`

- Janela principal sem menu textual. Barra superior azul-clara com
  "SIAC AGENDAMENTO" à esquerda e "Usuário: Administrador" à direita
  (minimizar/fechar). Rodapé azul-claro com créditos do desenvolvedor.
- Esquerda: ícone grande de agenda **sem legenda** + grade de ícones com legenda:
  `Usuários`, `Relatórios`, `Configurações`, `Clientes`, `Profissionais`.
- Direita: painel decorativo com hexágono/marca "siacsistemas".
- Correspondência no destino: shell/sidebar existente do NewSiacDbManager
  (`docs/architecture.md` — `src/app/`); os ícones viram itens de navegação.
  Ponto a corrigir na reprodução: o ícone principal (agendamento) não tem legenda
  na origem — no destino deve ter rótulo visível/acessível.
- Divergência menor: o `.dfm` traz "Usuário Logado: Administrador"; a captura
  exibe "Usuário: Administrador" (provável montagem em runtime ou versão
  divergente — a confirmar em `02-functional-analysis.md`).

### 3.2 Consulta de agendamentos — imagens 2 e 3 → `unit_agenda.dfm`

- Filtros no topo: `Data:` (calendário, `09/12/2026` em azul negrito),
  `Profissional:` (combo nome + especialidade, com botão-ícone de consulta),
  `Cliente:` (texto + botão-ícone), botão `Novo Agendamento` à direita.
- Grade dominante: colunas `Data | Horário | Cliente | Profissional`;
  rolagem vertical. Linhas amarelo-palha; selecionada em azul-claro/negrito.
- Rodapé do painel: "Pressione DEL para excluir o agendamento." — exclusão só
  por teclado, sem botão.
- Correspondência no destino: página com filtros + `src/components/ui/data-grid.tsx`
  (padrão de `docs/design-system.md`). Na reprodução, a exclusão deve ganhar
  ação visível e confirmação — não apenas a tecla DEL (ver tasks).

### 3.3 Novo agendamento (wizard) — imagem 4 → `unit_agendamento.dfm`

- Três passos numerados na vertical, cada um com botão-ícone à esquerda (sem texto):
  1. `1 - Selecione o Profissional` — combo (`TDBLookupComboBox`, editável).
  2. `2 - Dia e Horário` — data e hora **somente leitura** (cinza/`clSilver`:
     `medt_agendamentoData`, `medt_horaAgendamento`), preenchidos pelo submodal.
  3. `3 - Selecione o Cliente` — cliente e `Telefone`/`Celular` somente leitura
     (`edt_pesquisaCliente`, `medt_telefone`, `medt_celular`), preenchidos pela
     consulta de clientes; `Observações` editável (ex.: "teste 01" na captura).
- Ações: `Confirmar` (azul) e `Cancelar` (vermelho) centrados na base.
- Correspondência no destino: formulário em etapas no React; campos derivados
  somente leitura devem ser exibidos como tal (não editáveis), com seletores de
  profissional/cliente e de data/hora reutilizando as consultas correspondentes.

### 3.4 Escolha de horário — imagem 5 → `unit_agendamento_consulta.dfm`

- Cabeçalho: `Agendamento para o Profissional` + combo de profissional em largura total.
- Esquerda: data (calendário, azul negrito), `Selecione a Horário` [sic] com dois
  combos vazios lado a lado (hora `cbb_hora` e minutos `cbb_horarioMinutos`),
  `Observações`.
- Direita: grade `Horários Agendados para o Profissional`, colunas
  `Horário | Cliente` (vazia na captura).
- Ação única: `Confirmar` (azul, base-esquerda); fecha pelo `X` (`btn__fechar`).
- Correspondência no destino: seletor de data/hora com lista de horários ocupados
  do profissional na data (prevenção de conflito visível na origem).

### 3.5 Cadastro de clientes — imagem 1 → `unit_cliente_cadastro.dfm`

- Título "CADASTRO DE CLIENTES". Grupo "Informações Pessoais" e "Dados adicionais".
- `Tipo de pessoa`: radios `Jurídica` (selecionado na captura), `Física`, `Outros`.
- Campos: `CNPJ / CPF - Outros` (máscara, conteúdo ilegível na captura), `Nome *`,
  `RG`, `Data Nascimento` (`__/__`), `CEP *`, `Endereço *`, `Complemento *`,
  `Numero *` [sem acento], `Bairro *`, `Cidade *`, `Estado (UF)`, `Celular`
  (`(__)__-__`), `Fixo`, `Observações do Cliente`.
- Asterisco `*` visível em: Nome, CEP, Endereço, Complemento, Numero, Bairro, Cidade.
  **Atenção:** o asterisco é evidência visual; a obrigatoriedade efetiva só vale
  como regra se confirmada nos fontes (ver `02-functional-analysis.md` — não
  presumir validação só pelo `*`).
- Sem grade. Ações: `Gravar` (azul) / `Cancelar` (vermelho), centrados.
- Observação de schema: o banco (`clientes`) **não tem coluna de tipo de pessoa
  nem de CNPJ** — só `nr_cpf`. Esclarecido nos fontes (`02` §4.2): o tipo de
  pessoa é só UI/máscara (alterna CPF/CNPJ) e **não é persistido**; o conteúdo
  do campo vai para `nr_cpf` como digitado.

### 3.6 Consulta de clientes — imagem 7 → `unit_cliente_consulta.dfm`

- Pesquisa: "Digite o **Nome** ou **Endereço** para pesquisa." + campo + `Novo Cliente`.
- Grade sob "Informações Adicionais": `Cód. | Nome Fantasia | Endereço` (vazia na captura).
- Rodapé: "* Selecione o cliente e pressione DELETE para excluí-lo." e
  "* Click duas vezes sobre o cliente para EDITAR o cadastro." [sic]
- Ações: `Selecionar` (azul) / `Cancelar` (vermelho). Funciona também como
  seletora dentro do wizard de agendamento (devolve cliente + telefones).
- Correspondência no destino: lista/pesquisa reutilizável (consulta + seletor),
  com `data-grid.tsx`; exclusão/edição devem ter ações visíveis, não só
  DELETE/duplo-clique.

### 3.7 Cadastro de profissionais — imagem 8 → `unit_profissionais.dfm`

- Título "CADASTRO PROFISSIONAIS" [sic]. Formulário no topo + grade embutida:
  `Nome Profissional *`, `Especialidade *`, `Celular` (máscara `(__)__-__`);
  grade `Cód. | Nome | Especialidade` com linhas de exemplo (especialidades como
  PROGRAMADOR, GERENTE etc. — nomes omitidos).
- Ajuda sob a grade: "Selecione o profissional e pressione DELETE para excluí-lo."
  Ações: `Gravar` / `Cancelar`. Sem botão de excluir.
- Diferença estrutural: é o único cadastro com grade embutida no mesmo form.
- Divergência tela × banco a confirmar nos fontes: a grade exibe código (10, 11,
  18…), mas o script SQL declara `id_profissional INT NOT NULL` sem
  auto-incremento — quem gera o código é lacuna da análise funcional.

### 3.8 Cadastro de usuários — imagem 9 → `unit_usuario_cadastro.dfm`

- Título "CADASTRO USUÁRIOS". Grade 2×2: `Nome Usuário *`, `Login *`,
  `Senha *`, `Confirme Senha *` (senhas com `PasswordChar='*'` e
  `CharCase=ecUpperCase` no `.dfm`: `edt_senha`/`edt_senhaConfirma`).
- Ações: `Confirmar` (azul) / `Fechar` (vermelho) — "Fechar", não "Cancelar".
- O `.dfm` contém "Grupo de Usuário / Nível de Permissão" (`dbl_cmb_grupoUsuario`)
  com `Visible=False`: o campo existe no form mas está oculto — sua ausência na
  imagem é intencional. Se o nível de permissão era usado é questão para a
  análise funcional.
- Nunca reproduzir senha em texto claro; no destino, hash no backend (ver `04`).

### 3.9 Consulta de usuários — imagem 10 → `unit_usuario_consulta.dfm`

- Estrutura idêntica à consulta de clientes: pesquisa "Digite o nome do usuário
  para pesquisa", `Novo Usuário`, subtítulo "Lista de Usuários Cadastrados",
  grade `Cód. | Nome Usuário | Login Sistema` (vazia na captura).
- Ação única na base: `Cancelar` (vermelho) — **não há `Selecionar`**, ao contrário
  da consulta de clientes (coerente com uso autônomo pela Home).
- Rodapé: DELETE exclui; duplo-clique edita.

### 3.10 Configuração do servidor — imagem 11 → `unit_configurarServidor.dfm`

- Título "Configuração de Servidor"; subtítulo "Preencha de acordo com a
  configuração do banco de dados."; botão `Sair` no topo direito.
- Dois painéis com os mesmos 5 campos: "Configurando seu Servidor" (editável,
  com `Confirmar`/`Cancelar`) e "Configuração Atual" (somente leitura):
  `Caminho do Banco de dados / Servidor *`, `Porta *`, `Nome da Base de DADOS *`,
  `LOGIN *`, `SENHA *`.
- Valores de exemplo na captura: porta `3306` (MySQL), base `AGENDA` (genéricos);
  senha mascarada no painel superior e **em texto claro no painel inferior —
  valor omitido** (falha de UX/segurança da origem; não reproduzir).
- O `Caption` do form no `.dfm` é apenas `'s'` (residual); o título visível vem
  de um rótulo interno.
- Correspondência no destino: **não** copiar o conceito de exibir a senha atual.
  O destino já tem conexões salvas com DPAPI e sessão Oracle em memória
  (`docs/architecture.md`/`docs/security.md`); a configuração do Agenda deve ser
  mapeada para esse mecanismo (ver `04-architecture-mapping.md`).

## 4. Padrões visuais comuns (evidência, não regra)

- **Tema:** formulários em fundo branco; janela principal/agenda em azul-claro;
  rótulos cinza em Segoe UI; foco/seleção em azul (sublinhado, texto selecionado,
  data em azul negrito).
- **Grades:** linhas amarelo-palha, selecionada em azul-claro/negrito (profissionais,
  consultas, agenda).
- **Ações:** primária/confirmar em azul-claro (`Gravar`, `Confirmar`, `Selecionar`,
  `Novo …`) × secundária em vermelho (`Cancelar`, `Fechar`), em par na base.
  Exceções: consulta de usuários só tem `Cancelar`; escolha de horário só tem
  `Confirmar` + `X`.
- **Rótulos de saída inconsistentes:** `Cancelar` (maioria), `Fechar` (usuário),
  `Sair` (configuração), `X` (agenda/escolha de horário).
- **Sem menus nem abas** em nenhuma captura; navegação por ícones da Home e modais
  encadeados.
- **Exclusão/edição por teclado:** "pressione DELETE para excluir" e "clique duas
  vezes para editar" repetidos nas consultas — sem botões correspondentes.
- **Obrigatórios com `*`** nos cadastros; máscaras em CPF/CNPJ, CEP, RG, telefones, datas.
- **Botões-ícone sem texto** como seletores (profissional/cliente/calendário) e o
  ícone principal da Home sem legenda — descoberta apenas visual.
- **Capturas recortadas:** imagens de profissionais, usuário, escolha de horário,
  consulta (inicial) e wizard cortam bordas e mostram fragmentos de janelas
  subjacentes (trechos ilegíveis).
- **Data de captura:** `09/12/2026` nas imagens 2, 3, 4 e 5 (data do sistema à época).

## 5. Reprodução no NewSiacDbManager (resumo — detalhe em `04`/`05`)

| Elemento da origem | Equivalente no destino |
|---|---|
| Home por ícones (`unit_principal`) | Shell/sidebar + rotas existentes (`src/app/`); cada ícone vira item de navegação com rótulo |
| Grades de consulta (clientes/usuários/profissionais/agenda) | `src/components/ui/data-grid.tsx` + estados de carregando/vazio/erro na página (`docs/design-system.md`) |
| Formulários de cadastro com `*` e máscaras | Formulários React com os mesmos campos/rótulos; validação **somente** onde comprovada nos fontes (`02`) |
| Botões azul/vermelho `Gravar/Cancelar` etc. | Tokens do tema ativo (sem paleta fixa — `AGENTS.md` do destino); rótulos preservados quando forem comportamento, ajustados quando forem só inconsistência |
| DELETE exclui / duplo-clique edita | Ações visíveis equivalentes com confirmação e auditoria (padrão do destino para destrutivos) |
| Wizard 1-2-3 e submodal de horário | Fluxo em etapas com campos derivados somente leitura e lista de horários ocupados |
| Configuração de servidor (2 painéis, senha visível) | Não reproduzir a exibição da senha; reusar conexões salvas DPAPI/sessão do destino |

## 6. Lacunas visuais registradas

1. Sem capturas de **login** e de **relatórios** — layout dessas telas só pelos
   `.dfm`/`.pas` (ver `02-functional-analysis.md`).
2. Trechos ilegíveis por recorte nas imagens 4, 5, 8, 9 e 11 (bordas) — não
   transcritos por não serem legíveis.
3. Tipo de pessoa `Jurídica/Física/Outros` e campo `CNPJ / CPF - Outros` visíveis,
   mas sem coluna correspondente no schema SQL conhecido — **esclarecido nos
   fontes** (`02` §4.2): o tipo de pessoa é só UI/máscara, não é persistido; o
   conteúdo vai para a única coluna `nr_cpf`.
4. Filtros da consulta de agendamento preenchidos sem efeito visível sobre a
   grade na imagem 2 — **esclarecido nos fontes** (`02` §7.2): a busca por
   profissional+data monta a grade de slots fundida com Q12; o comportamento
   codificado prevalece sobre a aparência da foto.
