# Estoque Fácil

Gestão de produtos, fornecedores, movimentações e vendas para um pequeno negócio. Interface responsiva em português e valores em reais, com dados persistidos em SQLite.

## Executar

Requer **Node.js 22.13 ou superior**. Sem dependências externas e sem necessidade de `npm install`.

```sh
npm start
```

Abra **http://localhost:3200**. Cadastre seus produtos ou carregue a demonstração fictícia na instalação vazia.

## Funcionalidades

- Cadastro e edição de produtos: SKU único, categoria, custo, preço, mínimo e fornecedor.
- Saldo inicial, entradas e saídas com motivo e saldo posterior registrado.
- Alertas de estoque baixo e filtros por produto, categoria e disponibilidade.
- Vendas com vários itens e baixa automática de estoque em uma transação SQLite.
- Bloqueio de estoque negativo e prevenção de venda duplicada por chave de idempotência.
- Cancelamento com devolução ao estoque, mantendo a venda e os movimentos no histórico.
- Receita, margem bruta registrada, valor do estoque e gráfico dos últimos 7 dias.
- CSV de produtos e de todo o histórico de movimentações.
- Workspace protegido por senha quando exposto na rede.

Custos e preços são armazenados como **centavos inteiros**. Cada venda guarda uma cópia do preço e custo dos itens, preservando o histórico quando o produto é editado. A margem bruta mostrada não desconta despesas operacionais, impostos ou frete. O valor em estoque usa o custo atual cadastrado, não custo médio contábil.

## Configuração

Copie `.env.example` para `.env`. O `npm start` lê o arquivo automaticamente.

| Variável | Padrão / finalidade |
| --- | --- |
| `HOST` | `127.0.0.1`, acesso local |
| `PORT` | `3200` |
| `DATA_DIR` | `data`, pasta persistente do SQLite |
| `APP_PASSWORD` | Senha do workspace; vazia somente no computador local |
| `SESSION_SECRET` | Segredo de sessão; se omitido, muda ao reiniciar |
| `COOKIE_SECURE` | `true` quando servido por HTTPS |

Ao expor o serviço, configure senha forte, segredo aleatório com pelo menos 32 caracteres, `HOST=0.0.0.0` e HTTPS. Não versione `.env` nem `data`. Uma instância corresponde a um workspace compartilhado: contas individuais, permissões por função e múltiplas empresas não estão implementadas.

## Testes

```sh
npm test
```

Cobrem estoque insuficiente, reversão integral de uma venda com falha, idempotência, estorno único, persistência SQLite e integração HTTP de cadastro, venda, CSV e cancelamento.

## Estrutura e operação

`store.mjs`: regras e banco. `http.mjs`: servidor base e autenticação. `server.mjs`: API. `public/`: interface. `test/`: testes de domínio e integração.

O painel mostra as 200 vendas e movimentações mais recentes; os indicadores somam todas as vendas concluídas e o CSV de movimentações exporta todo o histórico. O aplicativo não emite nota fiscal, não processa pagamentos e não possui integração contábil. Para backup consistente, pare o servidor e copie a pasta `data`. Use um volume persistente na hospedagem.

Os testes de API executam os handlers HTTP reais em processo, sem abrir conexões de rede. Para validar a interface e o transporte HTTP no seu ambiente, inicie o aplicativo e percorra o fluxo no navegador.
