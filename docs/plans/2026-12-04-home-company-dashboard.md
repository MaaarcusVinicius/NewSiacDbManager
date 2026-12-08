# Home SIAC com grade de empresas

## Entendimento

Reformular a Home do NewSiacDbManager, preservando o shell e o design system
atuais, com uma visão operacional das empresas Oracle. A Home deve explicar a
finalidade do sistema — limpar dados de movimentação, preservar cadastros e
ajustar dados financeiros — sem sugerir que os fluxos planejados já estão
disponíveis.

## Escopo

- Mostrar o estado real da conexão Oracle e um atalho para conectar.
- Exibir uma grade de empresas baseada na consulta fornecida pelo usuário.
- Manter os nove campos do legado: Empresa ID, Ativo, Razão Social, Fantasia,
  Funcionários, Cadastros, Financeiro, Produtos e Estoque.
- Mostrar limpeza de movimentações, preservação cadastral e ajustes financeiros
  como objetivos futuros, com identificação explícita de “Planejado”.
- Manter atalhos para Conexão Oracle, DBA Oracle e Diagnóstico.

## Fora do escopo

- Implementar limpeza de movimentações, migração/conversão, preservação de
  cadastros ou alterações financeiras.
- Criar ou alterar dados Oracle.
- Mostrar contagens fictícias, dados de demonstração ou inferências como fatos.
- Enviar SQL arbitrário pelo frontend.

## Premissas

- Usar a consulta estática fornecida, ordenada por `RAZAO_SOCIAL`, no adapter
  Oracle Rust. A consulta é somente leitura.
- `QTD_ESTOQUE_EMPRESA` representa a soma truncada de estoque, não uma contagem
  de registros.
- Carregar todas as empresas retornadas, sem limite adicional, como no Delphi.
  Validar o tempo de resposta com o ambiente Oracle de teste.
- Os resultados ficam apenas em memória durante a sessão; não são persistidos no
  SQLite nem em arquivos.
- Sem conexão, a Home orienta a conexão. Consulta sem linhas e erros têm estados
  próprios, com mensagens seguras.

## Decisões

| Decisão | Razão |
|---|---|
| Painel centrado na grade de empresas | Mantém a intenção do print legado e coloca os dados principais em destaque. |
| Comando Tauri nomeado `get_companies` | Mantém o frontend sem acesso a SQL arbitrário e segue o limite arquitetural atual. |
| DTO tipado no Rust | Define o contrato React/Rust e permite testar o mapeamento do resultado Oracle. |
| Mostrar somente resultados reais | Evita atribuir contagens ou status inventados a empresas. |
| Identificar os três fluxos de limpeza como planejados | Reflete o objetivo do produto sem afirmar que os fluxos já foram implementados. |

## Desenho final

1. A Home mostra título e propósito do sistema, status Oracle e atalho para
   conexão.
2. Com uma sessão Oracle ativa, React chama `get_companies`; sem sessão, a grade
   apresenta uma instrução para conectar.
3. Rust executa a consulta fixa no `OracleProductRepository` por meio do
   `OracleRepository`, mapeia as linhas para um DTO de empresa e retorna dados
   somente leitura.
4. A grade tem cabeçalho semântico, rolagem horizontal e estados de carregamento,
   vazio e erro. Erros são normalizados sem expor SQL ou detalhes internos.
5. Abaixo da grade, três cards rotulados “Planejado” descrevem os objetivos
   futuros de movimentação, cadastro e financeiro.

## Verificação planejada

- Testes Rust do contrato e do mapeamento do resultado da consulta.
- Testes da Application Layer para sessão ausente e erro de consulta.
- Testes React dos estados desconectado, carregando, sucesso, vazio e erro.
- Lint, typecheck, testes completos e build do frontend.
