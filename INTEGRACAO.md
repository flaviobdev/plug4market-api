# Consolidaí e Plug4Market

## Preparação

Use Node 22, MySQL ou MariaDB, SQLite mestre e Redis (host redis). Instale com npm ci, gere ambos os clientes e compile.

```sh
npx prisma generate --schema prisma/master.prisma
npx prisma generate --schema prisma/schema.prisma
npm run build
```

Configure as variáveis do ambiente antes de inicializar a aplicação. PLUG4MARKET_ENV aceita sandbox (padrão) e production. Isole os bancos, o Redis e os tokens por ambiente. Verifique as tabelas do schema, inclusive os índices únicos de external_id e document, e se há gatilhos de conversão de pedidos. Evite dois processos criando a mesma venda. Não execute db push em uma base de cliente.

## Vínculo da loja já cadastrada

Confirme com o responsável o CNPJ e o ambiente do par de tokens da loja. No processo administrativo, injete as variáveis da aplicação, incluindo JWT_SECRET, JWT_TTL, JWT_ISSUER, JWT_AUDIENCE, MASTER_DATABASE_URL e as variáveis DB_*. Defina explicitamente PLUG4MARKET_ENV. Forneça LINK_TENANT (pastadados), LINK_CNPJ (14 dígitos), LINK_USER_ID (operador ativo), LINK_ACCESS_TOKEN e LINK_REFRESH_TOKEN por meio do gerenciador de segredos. Execute npm run link-store. Para atualizar um vínculo existente, defina também LINK_CONFIG_ID com o ID exato da configuração local. Retire as variáveis LINK_* ao terminar.

O comando valida os registros locais e grava as credenciais. Não cria a loja no HUB nem consulta a titularidade dos tokens. Valide com uma consulta de catálogo. Use uma única loja ativa por base para as operações de saída.

## Operação

Aponte API_PLUG4MARKET no ERP para a raiz da API intermediária. Configure POST /webhook por HTTPS na software house, WEBHOOK_ID e PLUG4MARKET_CNPJ_SOFTWARE_HOUSE. Verifique a URL existente antes de alterá-la, pois é compartilhada entre lojas. Confira as permissões do operador. O ERP envia produtos individualmente. Para sincronizar preço base e saldo de produtos enviados, habilite PLUG4MARKET_SYNC_TENANTS com os nomes pastadados separados por vírgulas após validar os saldos. O ciclo é de 15 minutos, com cache de até 24 horas. Deixe vazio para desativar.

A importação usa o status da consulta ao HUB. Pedidos ainda não aprovados ficam fora da gestão. Confira pendências de SKU, totais e cancelamentos na gestão do ERP. A aprovação não movimenta estoque automaticamente. Faça a separação no ERP. Revise cancelamentos antes de estornar estoque ou notas. Confirme a disponibilidade no canal, pois a publicação é assíncrona.

## Testes

Use npm test -- --runInBand. Para os testes com MariaDB, forneça PLUG_TEST_URL apontando exclusivamente para um banco descartável vazio de nome plugtests, preparado com o schema Prisma do tenant. Os testes gravam dados fictícios. Recrie somente esse banco isolado antes de uma nova execução.

## Referências

- [Primeiros passos](https://atendimento.tecnospeed.com.br/hc/pt-br/articles/4410708572311-Primeiros-passos-com-a-API-do-Plug4Market)
- [Webhook](https://atendimento.tecnospeed.com.br/hc/pt-br/articles/18302073160471-WebHook)
- [OpenAPI](https://api.sandbox.plug4market.com.br/api-json)
