# OpenSocial Desktop

O instalador inclui a janela Tauri, o comando `opensocial`, o Node, as ferramentas de leitura de mídia, o manual, as skills e o servidor local. Na versão 0.1.1, o atalho abre o estúdio local do usuário do sistema. A CLI e o MCP podem ser usados antes de abrir a janela. Marque **Iniciar o serviço ao entrar no sistema** para iniciar a fila no login. Fechar a janela mantém o processo ativo. O menu do OpenSocial na barra do sistema permite reabrir a janela, configurar a instalação e encerrar o serviço.

```sh
opensocial profile show
opensocial profile local
opensocial service start
opensocial service status
opensocial service stop
opensocial doctor --json
opensocial mcp
```

A troca de perfil direciona as próximas operações do CLI e do MCP para a instalação selecionada. Se a fila local já estiver ativa, ela continua processando suas publicações. Ao abrir outro perfil no desktop, selecione a instalação também na janela de configuração. Para usar um servidor ou a Cloud, execute `opensocial profile use https://social.exemplo.com` e `opensocial login`. O titular entra no servidor pelo navegador e autoriza as ferramentas. Cada instalação mantém sua biblioteca e seu histórico.

O serviço local atende em uma porta estável de loopback por usuário. A janela recebe uma sessão privada. CLI e MCP têm delegações locais separadas, sem o escopo de administração, que podem ser limitadas e revogadas em Configurações. Uma delegação revogada continua revogada após reiniciar. Para autorizar uma nova delegação no navegador, use `opensocial login --url ORIGEM`, com a origem mostrada em `opensocial profile show`. O diretório de dados usa `~/Library/Application Support/OpenSocial` no macOS, `%LOCALAPPDATA%\OpenSocial` no Windows e `$XDG_DATA_HOME/OpenSocial` (por padrão `~/.local/share/OpenSocial`) no Linux. Com o serviço parado, uma cópia do diretório inteiro permite restaurar banco, mídia e chave da instalação local. Para testes, use um diretório vazio em `OPENSOCIAL_DESKTOP_HOME`. O arquivo `service.log` nessa pasta registra falhas do serviço.

## Migrar uma instalação local existente

Para trazer os dados de uma instalação que já usa PGlite, encerre a API e o worker na origem. No desktop, use `opensocial service stop` e faça backup do diretório de dados. Com os dois serviços parados, copie as pastas `postgres` e `media` da origem para uma pasta `local` vazia dentro do diretório de dados do desktop. Se essa pasta já contiver um banco, reserve a pasta inteira como backup antes de iniciar a cópia.

Preserve a chave que criptografou as conexões na origem. Se a instalação usava `APP_SECRET`, grave seu valor em `local/app.key` com acesso restrito ao seu usuário. Se a instalação gerou `.data/app.key`, copie esse arquivo para `local/app.key`. Ao iniciar com `opensocial service start`, o serviço aplica as migrações ao banco copiado. Abra o aplicativo e entre uma vez com a conta existente que deseja vincular a este usuário do sistema. CLI e MCP passam a usar esse estúdio automaticamente. Uma instalação PostgreSQL de servidor pode continuar sendo usada diretamente pelo perfil de servidor próprio.

## Construir um instalador

O fluxo **OpenSocial desktop installers** no GitHub Actions gera artefatos para macOS Intel e Apple Silicon, Windows x64 e Linux x64. Execute pelo painel Actions. A geração de artefatos fica separada da publicação da release. O pacote Linux x64 usa Debian 12 como sistema de compilação e depende do WebKitGTK 4.1.

Para gerar o fonte correspondente a um commit, use `npm run package:source -- HEAD`. O tarball e seu SHA-256 ficam em `desktop/dist/source/`. Para a distribuição, use o mesmo commit nos jobs de fonte e de instaladores.

Para compilar no macOS, use Rust estável, Node 24 e as ferramentas de desenvolvimento do Xcode. Para Linux x64, siga a seção Debian e Ubuntu abaixo.

```sh
npm ci
npm run build
desktop/install/media.sh "$PWD/desktop/dist/media"
OPENSOCIAL_MEDIA_BIN="$PWD/desktop/dist/media/bin" node desktop/package.mjs
cargo build --locked --release --manifest-path desktop/Cargo.toml
node desktop/smoke.mjs
desktop/install/macos.sh
```

O empacotador lê a licença que acompanha a distribuição oficial do Node. Em outra instalação, indique o arquivo correspondente em `OPENSOCIAL_NODE_LICENSE`. No Windows, o workflow prepara a mídia com MSYS2, verifica a assinatura Microsoft do bootstrapper e gera o instalador com NSIS.

Configure as variáveis de repositório `OPENSOCIAL_AUTH_URL` e `OPENSOCIAL_AUTH_NETWORKS` ao ativar o serviço oficial, além dos indicadores de capacidade do TikTok. Apenas configurações públicas entram no pacote. O modo de simulação permite testar o ciclo de publicação na instalação local.

Para assinar e notarizar os pacotes macOS, habilite `sign` no workflow. Use Developer ID Application e Developer ID Installer em `APPLE_SIGNING_P12` (Base64), a senha em `APPLE_SIGNING_PASSWORD`, as identidades `APPLE_APP_IDENTITY` e `APPLE_INSTALLER_IDENTITY` e as credenciais `APPLE_NOTARY_KEY_P8`, `APPLE_NOTARY_KEY_ID` e `APPLE_NOTARY_ISSUER`.

## Windows 10 e 11 x64

No GitHub Actions, marque `windows_only` para gerar o candidato privado para PCs Intel e AMD. O artefato **OpenSocial-windows-x64** contém o instalador `-unsigned.exe` e seu SHA-256. O Windows Server usado na automação compila, instala, abre a janela, testa o CLI e verifica atualização, remoção e reinstalação. Use os PCs com Windows 10 22H2 (ESU) e Windows 11 para a aceitação do candidato.

1. Com uma conta comum, instale pelo `.exe`, abra pelo menu Iniciar e rode `opensocial --help` em novas sessões do PowerShell e do Prompt de Comando. Em um perfil de teste, inclua espaços e acentos no caminho. Com o WebView2 presente, confirme a instalação sem internet. Em uma máquina sem WebView2, confira o erro sem internet e a instalação ao reconectar.
2. Em um perfil novo, execute `opensocial accounts list --json` antes de abrir o aplicativo. Abra a janela e confira o mesmo estúdio. Execute `opensocial doctor --json` e chame `agents_connection` pelo MCP local. Reinicie e confira a persistência. Selecione um servidor HTTPS e confirme o login e o consentimento no navegador.
3. Use um vídeo de teste e uma conta de simulação. Agende uma publicação, feche a janela e confirme o envio. Confira a fila após reiniciar o serviço e após entrar no Windows com a opção de inicialização automática habilitada.
4. Atualize com uma janela e a fila abertas. Reabra o app, verifique biblioteca e histórico, desinstale e confira a remoção do atalho e do comando em um novo terminal. Reinstale e confira os dados preservados. Registre a versão de cada sistema, o SHA-256 do instalador e o resultado dos passos.

### Assinar e publicar para Windows

Na [pré-release 0.1.1](https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases/tag/v0.1.1-test.1), o pacote Windows é distribuído sem assinatura Authenticode, com verificação da CLI e do MCP no Windows Server 2022. Para preparar uma distribuição assinada, siga o procedimento abaixo.

Em uma máquina Windows autorizada, extraia o artefato **OpenSocial-windows-x64-signing-input** na sua própria pasta. Compare `source-commit.txt` com o commit do candidato aprovado. Com NSIS, SignTool do Windows SDK e uma identidade Authenticode pública acessível pelo repositório de certificados do usuário, execute na raiz do artefato:

```powershell
./desktop/install/windows.ps1 -SigningThumbprint ID_DA_IDENTIDADE
```

O passo gera `OpenSocial-<versão>-windows-x64.exe` e seu SHA-256. Verifique também a assinatura de `Uninstall.exe` após instalar. Repita instalação e atualização com esse arquivo exato nos dois PCs. Só depois publique uma nova pré-release no repositório público de downloads com o arquivo assinado, o SHA-256 e o código correspondente. Atualize a página de downloads e os guias em português e inglês somente após verificar os arquivos publicados.

## Atualizar e desinstalar

Antes de substituir ou remover um pacote, encerre o OpenSocial pelo menu da barra do sistema. O instalador usa o mesmo local por versão e os dados ficam no perfil do usuário. Para remover o programa no macOS, desative o início automático, mova OpenSocial dos Aplicativos para a Lixeira e remova o link `/usr/local/bin/opensocial` criado pelo instalador. No Windows use Aplicativos instalados e no Linux use o gerenciador de pacotes. A remoção do programa preserva a biblioteca para reinstalação.

## Instalador Debian e Ubuntu x64

Execute na raiz do projeto com Docker e Buildx.

```sh
docker buildx build --platform linux/amd64 -f desktop/install/Linux.Dockerfile --output type=local,dest=desktop/dist .
```

O build usa Debian 12 e glibc 2.36 como base. O teste instala o arquivo `.deb` em uma segunda imagem Debian limpa e verifica o CLI instalado, o perfil, a fila, a interface local e o manual com uma conta sem privilégios. O arquivo em `desktop/dist/` é o instalador aprovado por esse teste. A CI também instala o pacote em Ubuntu 24.04.
