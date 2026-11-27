# Começar no OpenSocial

Entre no estúdio e escolha onde seus arquivos e publicações vão ficar.

![Começar no OpenSocial](../media/login.webp)

## Escolher o instalador de teste

Na seção de downloads do site do OpenSocial, escolha o pacote que corresponde ao seu computador. O instalador inclui a janela do aplicativo, o comando `opensocial`, o serviço local, o manual e as oito skills de TikTok.

1. **Mac.** Abra o menu Apple e escolha **Sobre Este Mac**. Para um chip da série M, baixe Apple Silicon. Para um processador Intel, baixe Intel. Os pacotes exigem macOS 13.5 ou posterior. Esta versão de teste ainda não tem assinatura Developer ID nem notarização da Apple.
2. **Debian ou Ubuntu.** Baixe o arquivo `.deb` para x86-64. Na pasta do download, execute `sudo apt install ./OpenSocial-0.1.0-linux-amd64.deb` para instalar o app e suas dependências.
3. **Windows.** O instalador ainda não está disponível nesta versão de teste.

## No estúdio

1. Instale o pacote do OpenSocial para seu sistema e abra o aplicativo. O perfil local guarda os dados e processa a fila no computador. Para usar um servidor próprio, selecione sua origem HTTPS nas configurações do desktop. Desktop, CLI e MCP compartilham o perfil selecionado. Verifique a instalação com `opensocial --help` no terminal.
2. Em **Criar uma conta**, informe nome, e-mail e senha e confira os termos. Depois de entrar, selecione o workspace na barra lateral. Se recebeu um convite, abra o link usando a conta do e-mail convidado.

## Conferir o resultado

O chat indica que o estúdio abriu. Se sua biblioteca parece vazia, confira o workspace e o projeto selecionados. Para encerrar a sessão use **Sair**.

## Perfil e fila local

Use `opensocial profile show` para ver o perfil ativo. Selecione um servidor próprio com `opensocial profile use https://servidor.exemplo` ou volte ao computador com `opensocial profile local`. Cada instalação conserva seus dados e agendamentos.

O comando `opensocial service status` mostra o estado do serviço local. `opensocial service start` inicia o serviço e `opensocial service stop` interrompe a execução. A janela pode ser fechada enquanto o publicador continua em segundo plano. Para executar com o computador desligado, agende no perfil do servidor próprio.
