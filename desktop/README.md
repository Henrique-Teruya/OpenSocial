# OpenSocial Desktop

O instalador inclui a janela Tauri, o comando `opensocial`, o Node, as ferramentas de leitura de mídia, o manual, as skills e o servidor local. O atalho abre a seleção de instalação. Marque **Iniciar o serviço ao entrar no sistema** para iniciar a fila no login. Fechar a janela mantém o processo ativo. O menu do OpenSocial na barra do sistema permite reabrir a janela, configurar a instalação e encerrar o serviço.

```sh
opensocial profile show
opensocial profile local
opensocial profile use https://social.exemplo.com
opensocial service start
opensocial service status
opensocial service stop
opensocial login
opensocial doctor --json
opensocial mcp
```

A troca de perfil direciona as próximas operações do CLI e do MCP para a instalação selecionada. Se a fila local já estiver ativa, ela continua processando suas publicações. Ao abrir outro perfil no desktop, selecione a instalação também na janela de configuração. Um perfil remoto precisa de uma instalação OpenSocial HTTPS compatível. Cada instalação mantém sua biblioteca e seu histórico.

O serviço local atende em uma porta estável de loopback por usuário. As credenciais do CLI são vinculadas à origem da instalação. O diretório de dados usa `~/Library/Application Support/OpenSocial` no macOS, `%LOCALAPPDATA%\OpenSocial` no Windows e `$XDG_DATA_HOME/OpenSocial` (por padrão `~/.local/share/OpenSocial`) no Linux. Com o serviço parado, uma cópia do diretório inteiro permite restaurar banco, mídia e chave da instalação local. Para testes, use um diretório vazio em `OPENSOCIAL_DESKTOP_HOME`. O arquivo `service.log` nessa pasta registra falhas do serviço.

## Migrar uma instalação local existente

Para trazer os dados de uma instalação que já usa PGlite, encerre a API e o worker na origem. No desktop, use `opensocial service stop` e faça backup do diretório de dados. Com os dois serviços parados, copie as pastas `postgres` e `media` da origem para uma pasta `local` vazia dentro do diretório de dados do desktop. Se essa pasta já contiver um banco, reserve a pasta inteira como backup antes de iniciar a cópia.

Preserve a chave que criptografou as conexões na origem. Se a instalação usava `APP_SECRET`, grave seu valor em `local/app.key` com acesso restrito ao seu usuário. Se a instalação gerou `.data/app.key`, copie esse arquivo para `local/app.key`. Ao iniciar com `opensocial service start`, o serviço aplica as migrações ao banco copiado. Entre com a conta existente e reconecte o CLI à nova origem. Uma instalação PostgreSQL de servidor pode continuar sendo usada diretamente pelo perfil de servidor próprio.

## Construir um instalador

O fluxo **OpenSocial desktop installers** no GitHub Actions gera artefatos para macOS Intel e Apple Silicon, Windows x64 e Linux x64. Execute pelo painel Actions. A geração de artefatos fica separada da publicação da release. O pacote Linux x64 usa Debian 12 como sistema de compilação e depende do WebKitGTK 4.1. O instalador Windows inclui o bootstrapper oficial do WebView2, que requer internet durante a instalação quando o runtime estiver ausente.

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

Para candidatos públicos, habilite a opção de assinatura no workflow. O macOS requer Developer ID Application e Developer ID Installer em `APPLE_SIGNING_P12`, a senha em `APPLE_SIGNING_PASSWORD`, as identidades `APPLE_APP_IDENTITY` e `APPLE_INSTALLER_IDENTITY` e as credenciais `APPLE_NOTARY_KEY_P8`, `APPLE_NOTARY_KEY_ID` e `APPLE_NOTARY_ISSUER`. O Windows usa o certificado Authenticode em `WINDOWS_SIGNING_PFX` e `WINDOWS_SIGNING_PASSWORD`. Os dois arquivos de certificado usam Base64. Os pacotes locais sem assinatura recebem o sufixo `-unsigned`.

## Atualizar e desinstalar

Antes de substituir ou remover um pacote, encerre o OpenSocial pelo menu da barra do sistema. O instalador usa o mesmo local por versão e os dados ficam no perfil do usuário. Para remover o programa no macOS, desative o início automático, mova OpenSocial dos Aplicativos para a Lixeira e remova o link `/usr/local/bin/opensocial` criado pelo instalador. No Windows use Aplicativos instalados e no Linux use o gerenciador de pacotes. A remoção do programa preserva a biblioteca para reinstalação.

## Instalador Debian e Ubuntu x64

Execute na raiz do projeto com Docker e Buildx.

```sh
docker buildx build --platform linux/amd64 -f desktop/install/Linux.Dockerfile --output type=local,dest=desktop/dist .
```

O build usa Debian 12 e glibc 2.36 como base. O teste instala o arquivo `.deb` em uma segunda imagem Debian limpa e verifica o CLI instalado, o perfil, a fila, a interface local e o manual com uma conta sem privilégios. O arquivo em `desktop/dist/` é o instalador aprovado por esse teste. A CI também instala o pacote em Ubuntu 24.04.
