# Padrão DataGrid / tabelas

## Entendimento

Definir um padrão de layout reutilizável para tabelas no NewSiacDbManager,
baseado no exemplo enviado pelo usuário. O exemplo orienta a estrutura do grid;
ele não substitui nem sobrescreve o tema selecionado na página Aparência.

O projeto contém três tabelas atuais:

- Empresas Oracle na página inicial.
- Usuários Oracle na página DBA.
- Produtos ativos na página de conexão Oracle.

## Escopo

- Criar uma base local reutilizável para tabelas HTML semânticas.
- Aplicá-la às três tabelas existentes.
- Padronizar moldura, rolagem horizontal, densidade de linhas, espaçamento de
  células, divisórias e alinhamento de colunas numéricas e de ações.
- Registrar as regras para novas tabelas em `docs/design-system.md`.
- Preservar dados, colunas, mensagens de estado, atualização e ações existentes.

## Fora do escopo

- Alterar cores, fontes, raios ou identidade do tema selecionado.
- Forçar modo escuro ou introduzir uma paleta própria para tabelas.
- Adicionar seleção por checkbox, paginação, busca, ordenação ou menus de ação.
- Alterar consultas, limites, permissões ou comportamento do backend.
- Adicionar uma biblioteca externa de DataGrid.

## Requisitos não funcionais e premissas

- **Aparência:** herdada do tema selecionado; usar tokens e componentes já
  existentes, sem cores ou fontes fixas.
- **Desempenho:** não adicionar dependências nem virtualização sem evidência de
  necessidade; manter a renderização dos dados atuais.
- **Escala:** conservar os limites e a forma de carregamento que cada página já
  possui.
- **Segurança:** não alterar acesso a dados, operações Oracle ou fluxos de
  confirmação destrutivos.
- **Confiabilidade:** manter estados de carregamento, vazio, erro e atualização.
- **Manutenção:** centralizar o layout em componente local e documentar o padrão.

## Decisões

| Decisão | Alternativas consideradas | Motivo |
|---|---|---|
| Usar uma base local de DataGrid | Repetir classes por página; instalar biblioteca externa | Reuso sem dependência ou funcionalidades desnecessárias. |
| Manter `<table>` semântico | Usar `role="grid"` | Não haverá navegação/edição tipo planilha que justifique semântica de grid interativo. |
| Manter comportamento visual do tema selecionado | Aplicar sempre a aparência escura do exemplo | O usuário escolhe o tema na página Aparência; o exemplo serve como referência de layout. |
| Alterar somente a apresentação estrutural | Adicionar seleção, paginação, busca ou ordenação | O pedido aprovado é padronização visual, sem novos comportamentos. |
| Aplicar a base às três tabelas existentes | Atualizar somente uma página | Criar consistência em todo o projeto e estabelecer o padrão futuro. |

## Desenho

Criar `src/components/ui/data-grid.tsx` como um wrapper de layout para uma tabela
semântica. A página fornecerá o nome acessível, cabeçalhos e linhas; a base
fornecerá a estrutura compartilhada:

- contêiner com moldura e raio derivados dos tokens existentes;
- rolagem horizontal para tabelas mais largas que a área disponível;
- espaçamento coerente entre cabeçalho, linhas e células;
- divisórias discretas entre cabeçalho e registros;
- alinhamento à direita para dados numéricos e ações, conforme cada tabela;
- tipografia, cores, estados e contraste herdados do tema ativo.

O componente não será dono de consultas, seleção, paginação, ações ou estados
assíncronos. Cada página continuará responsável por esses dados e
comportamentos. Estados sem resultados não precisam renderizar uma tabela vazia.

## Migração e verificação

1. Criar e testar a base de DataGrid.
2. Migrar as tabelas de empresas, usuários DBA e produtos ativos sem alterar
   colunas ou comportamento.
3. Atualizar `docs/design-system.md` com as regras para tabelas futuras.
4. Verificar testes do componente e das páginas, lint, typecheck e build.
5. Conferir visualmente o layout em modos claro e escuro, confirmando que cores
   e tipografia continuam correspondendo ao tema selecionado.

## Critérios de aceite

- As três tabelas usam o mesmo padrão estrutural reutilizável.
- A aparência continua fiel ao tema selecionado pelo usuário.
- Colunas, dados, atualização, estados assíncronos e ações permanecem funcionais.
- Não são introduzidos checkbox, paginação, busca, ordenação ou dependências.
- O layout mantém rolagem horizontal quando necessário e semântica acessível de
  tabela.
