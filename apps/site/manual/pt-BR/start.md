# Começar no OpenSocial

Entre no estúdio e escolha onde seus arquivos e publicações vão ficar.

![Começar no OpenSocial](../media/login.webp)

## Escolher o instalador de teste

Na seção de downloads do site do OpenSocial, escolha o pacote que corresponde ao seu computador. O instalador inclui a janela do aplicativo, o comando `opensocial`, o serviço local, o manual e as oito skills de TikTok.

1. **Mac.** Abra o menu Apple e escolha **Sobre Este Mac**. Para um chip da série M, baixe Apple Silicon. Para um processador Intel, baixe Intel. Os pacotes exigem macOS 13.5 ou posterior. Esta versão de teste ainda não tem assinatura Developer ID nem notarização da Apple.
2. **Debian ou Ubuntu.** Baixe o arquivo `.deb` para x86-64. Na pasta do download, execute `sudo apt install ./OpenSocial-0.1.1-linux-amd64.deb` para instalar o app e suas dependências.
3. **Windows.** No Windows x64, execute o instalador `OpenSocial-0.1.1-windows-x64-unsigned.exe`. Esta pré-release usa um instalador sem assinatura Authenticode. Para conferir a integridade, compare o resultado de `Get-FileHash .\OpenSocial-0.1.1-windows-x64-unsigned.exe -Algorithm SHA256` com `SHA256SUMS.txt`.

## No estúdio

1. Instale o pacote do OpenSocial para seu sistema e abra o aplicativo. O perfil local guarda os dados e processa a fila no computador. Para usar um servidor próprio, selecione sua origem HTTPS nas configurações do desktop. Desktop, CLI e MCP compartilham o perfil selecionado. Verifique a instalação com `opensocial --help` no terminal.
2. No desktop 0.1.1, o estúdio pessoal abre automaticamente. Se já havia contas nesta instalação, entre uma vez com a conta que quer manter. Em um servidor ou na Cloud, entre ou escolha **Criar uma conta**. Abra convites com a conta do e-mail convidado.

## Conferir o resultado

O chat indica que o estúdio abriu. Se sua biblioteca parece vazia, confira o workspace e o projeto selecionados. No servidor, use **Sair** para encerrar a sessão.

## Perfil e fila local

Use `opensocial profile show` para ver o perfil ativo. Selecione um servidor próprio com `opensocial profile use https://servidor.exemplo` ou volte ao computador com `opensocial profile local`. Cada instalação conserva seus dados e agendamentos.

O comando `opensocial service status` mostra o estado do serviço local. `opensocial service start` inicia o serviço e `opensocial service stop` interrompe a execução. A janela pode ser fechada enquanto o publicador continua em segundo plano. Para executar com o computador desligado, agende no perfil do servidor próprio.
