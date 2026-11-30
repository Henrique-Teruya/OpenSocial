# Get started with OpenSocial

Sign in and choose where to keep your media and publications.

![Get started with OpenSocial](../media/login.webp)

## Choose a test installer

Open the downloads section of the OpenSocial website and select the package for your computer. Each installer includes the desktop app, the `opensocial` command, the local service, the offline manual and eight TikTok skills.

1. **Mac.** Open the Apple menu and choose **About This Mac**. Choose Apple Silicon for an M-series chip or Intel for an Intel processor. Both packages require macOS 13.5 or later. These test builds lack Apple Developer ID signing and notarization.
2. **Debian or Ubuntu.** Download the x86-64 `.deb` file. In the download folder, run `sudo apt install ./OpenSocial-0.1.1-linux-amd64.deb` to install the app and its dependencies.
3. **Windows.** On Windows x64, run `OpenSocial-0.1.1-windows-x64-unsigned.exe`. This pre-release installer is unsigned. Compare `Get-FileHash .\OpenSocial-0.1.1-windows-x64-unsigned.exe -Algorithm SHA256` with `SHA256SUMS.txt` to verify it.

## In the studio

1. Install the package for your operating system and open OpenSocial. The local profile stores your data and runs the delivery queue on your computer. For a self-hosted installation, select its HTTPS origin in the desktop settings. Desktop, CLI and MCP share the active profile. Run `opensocial --help` in your terminal to verify installation.
2. On desktop 0.1.1, the personal studio opens automatically. If this installation already has accounts, sign in once with the account to keep. For self-hosted servers or Cloud, sign in or choose **Criar uma conta**. Open invitations using the invited email account.

## Check the result

The chat opens when the studio is ready. If your library looks empty, check the selected workspace and project. On a server, use **Sair** to sign out.

## Profiles and the local queue

Run `opensocial profile show` to inspect the active profile. Switch to a self-hosted server with `opensocial profile use https://server.example` or return to this computer with `opensocial profile local`. Each installation retains its own data and scheduled posts.

Use `opensocial service status` to inspect the local service, `opensocial service start` to start it and `opensocial service stop` to stop it. The window can close while the publisher continues in the background. Use the self-hosted server profile to deliver while your computer is off.
