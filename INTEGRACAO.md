# Consolidaí e Plug4Market

## Preparação

Use Node 22, MySQL ou MariaDB, SQLite mestre e Redis (host redis). Instale com npm ci, gere ambos os clientes e compile.

```sh
npx prisma generate --schema prisma/master.prisma
npx prisma generate --schema prisma/schema.prisma
npm run build
```

Configure as variáveis do ambiente antes de inicializar a aplicação. PLUG4MARKET_ENV aceita sandbox (padrão) e production. Isole os bancos, o Redis e os tokens por ambiente. Verifique as tabelas do schema, inclusive os índices únicos de external_id e document, e se há gatilhos de conversão de pedidos. Evite dois processos criando a mesma venda. Não execute db push em uma base de cliente.

## Clientes → Editar → Plug4Market

A equipe administrativa usa a aba no cadastro salvo do cliente. O servidor do ERP precisa da URL raiz API_PLUG4MARKET, de PLUG4MARKET_ADMIN_EMAIL e PLUG4MARKET_ADMIN_PASSWORD de um super_admin da API intermediária e de PLUG4MARKET_ADMIN_SECRET correspondente a SECRET_HEADER. Use HTTPS ou rede privada protegida. Substitua os segredos antigos do ERP antes de publicar. Defina as variáveis para o processo PHP, inclusive no PHP-FPM quando aplicável.

Na API, configure o CNPJ da software house em PLUG4MARKET_CNPJ_SOFTWARE_HOUSE, a conta ADMIN do painel em PLUG4MARKET_LOGIN e PLUG4MARKET_PASSWORD e os parâmetros JWT, Redis, SQLite e MySQL. As lojas devem estar autorizadas para essa conta. Aplique primeiro a API. O ERP usa POST /auth/plug4market/store com autenticação administrativa e x-tenant-name. A rota create-store continua disponível e usa os dados salvos nos bancos. Valide estes dados antes de usar clientes antigos da API.

1. Confira o ambiente e selecione o operador ativo da empresa, responsável pelo envio de produtos e pela integração de pedidos.
2. Para uma nova loja, confira razão social, nome fantasia, inscrição estadual e endereço no perfil da empresa, além de responsável, e-mail e telefone no cadastro de Clientes. Salve as alterações antes de consultar a aba. Use Criar loja Plug4Market somente para um novo CNPJ e e-mail único.
3. Para uma loja já cadastrada no painel, escolha Vincular loja existente. O servidor obtém os tokens pelo CNPJ da empresa e da software house e testa o catálogo. Se a criação externa funcionou e a gravação local falhou, use o vínculo para recuperar a loja.
4. Testar conexão consulta o catálogo. Renovar credenciais e salvar vínculo gera um novo par de tokens, atualiza o operador e mantém a situação ativa ou pausada. Sincronizar preço e estoque solicita uma execução pela fila, independente do agendamento. Apenas produtos enviados são atualizados. Consulte o HUB ao terminar.

O comando link-store é uma ferramenta administrativa alternativa. Não é necessário na operação pela aba.

## Operação

Aponte API_PLUG4MARKET no ERP para a raiz da API intermediária. Configure POST /webhook por HTTPS na software house, WEBHOOK_ID e PLUG4MARKET_CNPJ_SOFTWARE_HOUSE. Verifique a URL existente antes de alterá-la, pois é compartilhada entre lojas. Confira as permissões do operador. O ERP envia produtos individualmente. A aba Plug4Market salva a configuração por empresa em plugmarket_loja_config. A integração ativa permite pedidos e envios manuais. Ao desativá-la, o ERP interrompe o recebimento dos pedidos e os envios, mantendo as preferências. O canal de venda continua operando. Antes de reativar, confira a validade das credenciais e concilie os pedidos do período.

Use Salvar preferências para escolher sincronização de preço de venda, estoque, ambos ou nenhum. Por padrão, os dois envios automáticos começam desligados nas lojas novas. A cada 15 minutos a fila consulta as configurações das empresas ativas, com até quatro tarefas simultâneas por processo e páginas de 100 produtos enviados. Saldo zero pode ser enviado. Valores inalterados ficam em cache por até 24 horas. O botão manual continua enviando os dois campos na loja ativa, mesmo sem agendamento.

## Atualização das bases existentes

Antes de iniciar a nova API, gere os dois clientes Prisma conforme as instruções acima. Com as variáveis de conexão configuradas, mantenha a lista anterior PLUG4MARKET_SYNC_TENANTS apenas para a primeira migração de cada ambiente. Faça backup e execute com uma conta habilitada para ALTER e UPDATE.

```sh
npm run migrate:catalog
npm run migrate:catalog -- --apply
```

O primeiro comando lista a situação sem gravar. O segundo percorre as bases cadastradas em sequência, adiciona sync_stock e sync_price quando ausentes e preenche somente valores nulos. Para lojas ativas da lista antiga, os dois passam a 1. Para as demais, 0. Bases sem módulo são ignoradas. Falhas são listadas e resultam em código de saída diferente de zero. Corrija as falhas e repita antes de implantar. A migração preserva opções já gravadas.

Remova a lista antiga após a migração. Publique a API e depois o ERP. Não é preciso reiniciar o serviço para alterar opções na tela. Novas bases devem usar o schema atualizado. O script também pode ser compilado e executado com node dist/prisma/migrate-catalog.js --apply.

A importação usa o status da consulta ao HUB. Pedidos ainda não aprovados ficam fora da gestão. Confira pendências de SKU, totais e cancelamentos na gestão do ERP. A aprovação não movimenta estoque automaticamente. Faça a separação no ERP. Revise cancelamentos antes de estornar estoque ou notas. Confirme a disponibilidade no canal, pois a publicação é assíncrona.

## Testes

Use npm test -- --runInBand. Para os testes com MariaDB, forneça PLUG_TEST_URL apontando exclusivamente para um banco descartável vazio de nome plugtests, preparado com o schema Prisma do tenant. Os testes gravam dados fictícios. Recrie somente esse banco isolado antes de uma nova execução.

## Referências

- [Primeiros passos](https://atendimento.tecnospeed.com.br/hc/pt-br/articles/4410708572311-Primeiros-passos-com-a-API-do-Plug4Market)
- [Webhook](https://atendimento.tecnospeed.com.br/hc/pt-br/articles/18302073160471-WebHook)
- [OpenAPI](https://api.sandbox.plug4market.com.br/api-json)
- [Criação de lojas](https://atendimento.tecnospeed.com.br/hc/pt-br/articles/35916910583575-Cria%C3%A7%C3%A3o-de-Lojas)
