# Conectar sua IA

O chat usa a conta que você autorizar no provedor. A instalação também permite consultar o OpenSocial a partir de clientes de IA compatíveis com MCP.

Em **Configurações → Inteligências artificiais**, use **Continuar com ChatGPT** para autorizar seu plano no navegador. Para o Google, instale o Antigravity CLI (`agy`) com suporte a ACP e selecione **Entrar com Google**. Para a Anthropic, instale o Claude Code (`claude`) e selecione **Entrar pelo Claude Code**. O cliente oficial abre o navegador e mantém sua própria sessão. Depois do login, volte ao chat e selecione o modelo oferecido para sua conta.

Para Claude Code ou Antigravity, use o cliente oficial com o conector OpenSocial. O comando `opensocial agents setup` aceita o nome do cliente. Autorize o acesso ao workspace e abra uma nova conversa no cliente. Use `agents_connection` para conferir a instalação e as contas permitidas.

## Conectar o chat ao staging

No computador do operador, execute `PUBLIC_URL=https://SEU-ESTUDIO npm run studio` na raiz do projeto. Mantenha a ponte aberta enquanto usa o chat. Se o desktop já ocupar a porta 41731, defina `STUDIO_PORT=41732` ao iniciar essa ponte e informe 41732 em **Endereço da ponte local** nas configurações de IA desta origem. Na mesma máquina, abra o Estúdio nessa origem HTTPS, entre no workspace e visite Configurações → Inteligências artificiais. Autorize o acesso à rede local se o navegador solicitar.

Com `codex` autenticado no PATH da ponte, **Usar Codex CLI local** conecta o modelo padrão desse cliente. Se você já entrou no Claude Code ou no Antigravity, selecione **Usar cliente ou API já configurada**. Sem chave de API, a ponte usa a sessão existente do cliente oficial. No Antigravity, use uma versão com `--settings` e `--input-format stream-json`. No Claude Code, use uma versão com `--tools` e `--strict-mcp-config`. A ponte inicia uma sessão de texto com as ferramentas locais bloqueadas. O Estúdio executa as consultas ao workspace e apresenta as propostas para revisão.

Se preferir usar API para Claude, configure `ANTHROPIC_API_KEY` e `OPENSOCIAL_CLAUDE_MODEL` no ambiente da ponte com um modelo liberado pela Anthropic. Para a API Antigravity, configure `GEMINI_API_KEY` de um projeto com acesso ao agente gerenciado e faturamento habilitado. `OPENSOCIAL_ANTIGRAVITY_AGENT` permite selecionar outra versão compatível. A conexão por API faz uma consulta curta de verificação e consome a cota do provedor. As chaves ficam no ambiente da ponte.

Clique em Conectar na ficha do provedor, volte ao chat e escolha o modelo. Para testar, peça duas legendas para um vídeo de bastidores e depois peça o calendário do workspace. Uma falha HTTP 401/403 requer conferir a autorização, 404 pode indicar modelo indisponível e 429 indica limite de uso. Para operar a partir do cliente oficial de cada agente, use o guia `agents`.
