# Connect your AI

Chat uses the provider account you authorize. You can also access OpenSocial from an AI client that supports MCP.

In AI settings, select **Continuar com ChatGPT** to authorize your plan in the browser. For Google, install Antigravity CLI (`agy`) with ACP support and select **Entrar com Google**. For Anthropic, install Claude Code (`claude`) and select **Entrar pelo Claude Code**. The official client opens the browser and manages its own session. Return to chat and select a model offered for your account.

For Claude Code or Antigravity, use the official client with the OpenSocial connector. The `opensocial agents setup` command accepts the client name. Authorize access to your workspace and open a fresh conversation in the client. Use `agents_connection` to verify the installation and permitted accounts.

## Pair with staging

On the operator's computer run `PUBLIC_URL=https://YOUR-STUDIO npm run studio` from the project root. If another installation uses port 41731, set `STUDIO_PORT=41732` and enter 41732 in the local bridge settings for this origin. Keep the bridge running and open that HTTPS origin on the same computer. In Settings, pair your provider and allow local network access if prompted. Select the local Codex CLI option to use an authenticated `codex` executable on PATH, or continue with ChatGPT for browser sign-in. With no API key, the bridge uses an authenticated `claude` or `agy` executable on PATH. Antigravity needs `--settings` and streaming JSON input support. Claude Code needs `--tools` and strict MCP config support. The bridge requests text with client tools disabled and runs authorized studio queries itself. For API access, configure `ANTHROPIC_API_KEY` and `OPENSOCIAL_CLAUDE_MODEL` on the bridge for Claude. For the managed Antigravity agent, set `GEMINI_API_KEY` for a billing-enabled project with agent access. Optionally override `OPENSOCIAL_ANTIGRAVITY_AGENT`. API pairing sends a small billable test request. Select the paired model in chat and ask for a caption and the current calendar. For external clients see the `agents` guide.
