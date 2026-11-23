# Operação comercial do OpenSocial

A Seele 7th vende uma assinatura de R$ 100,00 por mês para cada workspace. O catálogo na Stripe se chama **OpenSocial Estúdio**. O assinante entra no OpenSocial e autoriza cada rede em Contas. A operação cadastra as credenciais das redes uma vez no servidor. Os tokens de usuários e as delegações continuam vinculados ao respectivo estúdio.

## Vitrine

A página comercial, os termos, a privacidade, a exclusão de dados e o contato têm endereços independentes, acessíveis sem conta. No aplicativo, abra `/conhecer`, `/termos`, `/privacidade`, `/exclusao-de-dados` e `/contato`. O chat fica em `/estudio`. Links anteriores com convites e autorizações mantêm os parâmetros. Os arquivos públicos são gerados por `node apps/site/build.mjs`. Para publicar apenas a vitrine, execute `node apps/site/build.mjs --hosted` e use somente `apps/site/dist`. Enquanto o estúdio estiver local, essa edição recebe solicitações por e-mail. Quando o estúdio estiver hospedado, defina `STUDIO_PUBLIC_URL=https://seu-endereco/estudio` ao gerar a vitrine.

## Publicar o estúdio em um servidor

Em um servidor da organização com Docker, configure o DNS do endereço do estúdio para esse servidor e permita as portas 80 e 443. No arquivo privado de configuração, defina `STUDIO_HOST` com o nome do host sem protocolo ou caminho e comece com `BILLING_MODE=preview`. Gere os segredos do servidor com `npm run setup`. O comando abaixo cria o estúdio e o ponto de entrada HTTPS. O banco e o armazenamento usam volumes próprios. Providencie backups fora do servidor antes de receber dados de clientes.

```sh
docker compose -f compose.yaml -f compose.hosted.yaml up -d --build
```

O Caddy encaminha o tráfego para o painel e renova o certificado. Verifique o endereço público, `/health` e o acesso ao chat pelo navegador. Registre a mesma origem nos retornos das redes e na Stripe. [HTTPS automático do Caddy](https://caddyserver.com/docs/automatic-https)

## Cobrança

1. No servidor da aplicação, configure uma origem HTTPS em `PUBLIC_URL`. Preserve `APP_SECRET`, o banco e os arquivos entre implantações. Um domínio que hospeda apenas a vitrine não recebe retornos do estúdio.
2. Na área de testes da Stripe, use um preço recorrente mensal em BRL de 10.000 centavos, uma unidade por estúdio. Configure `BILLING_MODE=test`, `STRIPE_PRICE_ID` e `STRIPE_SECRET_KEY`. A chave só precisa de acesso às operações de preços, clientes, assinaturas, Checkout e portal utilizadas pelo servidor. Configure e ative o portal do cliente com cancelamento e atualização da forma de pagamento. Desabilite troca de plano e mudança da quantidade.
3. Cadastre `https://seu-endereco/api/billing/stripe/webhook` como destino de eventos da conta. Habilite os eventos `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated` e `customer.subscription.deleted`. Salve o segredo de assinatura do destino em `STRIPE_WEBHOOK_SECRET`. As credenciais de teste e produção são separadas. Use o gerenciador de segredos da hospedagem.
4. Crie dois estúdios de teste. Conclua um checkout de teste, confirme o acesso ao chat apenas no estúdio pago, depois teste cancelamento, falha de pagamento, nova tentativa e retorno do portal. O endereço de retorno sozinho não libera o produto. O servidor verifica a assinatura da notificação e consulta a cobrança na Stripe.
5. Para abrir as vendas, revise as informações do fornecedor, as políticas de atendimento e privacidade, o status das redes e a entrega da ponte de edição aos clientes. Ative a conta comercial na Stripe. Troque para `BILLING_MODE=live` com as três configurações de produção e habilite o portal também em produção. O servidor exige HTTPS para venda real e valida moeda, valor e recorrência antes de criar o checkout.

Com `BILLING_MODE=auto`, a instalação em localhost mantém o estúdio local. Em endereço externo, estúdios sem assinatura ficam bloqueados mesmo que faltem as chaves. O titular pode usar **Configurações → Assinatura** para abrir a Stripe. Membros podem trabalhar no estúdio já pago pelo titular. Um estúdio novo precisa de assinatura própria.

## Redes e IA

Configure os identificadores e segredos de cada rede no serviço. Em modo comercial os clientes não podem trocar essas chaves. Registre o retorno público de cada rede no mesmo domínio do estúdio antes de convidar clientes. Para o YouTube, conclua o acesso para usuários externos. O aplicativo novo da Meta requer concluir a integração com login unificado. O TikTok precisa de configuração e revisão para o login de perfil. Publicação direta no TikTok requer uma integração separada.

A edição usa as contas de IA do cliente em uma ponte local com os provedores e o ambiente de renderização instalados. Aponte a ponte para a origem HTTPS do estúdio usando `PUBLIC_URL`. O pareamento comercial usa um convite de uso único emitido pelo titular e validado pelo serviço. A chave de criptografia do servidor fica exclusivamente na operação. Valide a instalação e o pareamento no computador de um cliente antes da abertura geral.

Documentação oficial da [Stripe Checkout](https://docs.stripe.com/billing/subscriptions/build-subscriptions) e do [portal do cliente](https://docs.stripe.com/customer-management).
