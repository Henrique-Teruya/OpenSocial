# Conectar uma rede social

Confirme a identidade e a permissão de publicação antes de selecionar um vídeo.

![Conectar uma rede social](../media/accounts.webp)

## No estúdio

1. Abra **Contas** e escolha uma rede habilitada. No fluxo oficial do OpenSocial, copie o código de autorização mostrado, abra o endereço indicado e confirme o código. Após autorizar no provedor, volte ao aplicativo e selecione **Concluí a autorização**. Em instalações independentes, o titular pode cadastrar seu próprio aplicativo de desenvolvedor e usar o endereço de retorno mostrado nas configurações.
2. Faça login na própria rede. No YouTube escolha o canal pelo @, mesmo que o nome exibido esteja em outro idioma. No Instagram selecione o perfil profissional autorizado pela Meta. No TikTok autorize o perfil e confira se a instalação e a conta permitem Direct Post e a visibilidade escolhida.

## Conferir o resultado

Na volta, confira a foto, o nome e o @ no cartão. Use `opensocial accounts list --json` e leia `diagnosis.blocked`, `mode` e `confirmation`. Reconecte a conta indicada se faltarem permissões. Desconectar revoga o acesso local e remove métricas armazenadas dessa conta.
