# Comece aqui como agente

Conheça a instalação, obtenha consentimento e confirme o destino antes de selecionar arquivos.

![Conexão do agente](../media/agents.webp)

## Conectar ao estúdio

Use a origem do estúdio que atende `/api/v1/info`. O site público da documentação oferece exemplos. O comando abaixo usa uma instalação local. Na primeira conexão da ferramenta, confira o nome e o estúdio e clique em **Continuar**. As contas atuais e futuras ficam disponíveis para as ações que a rede autorizou. A conexão dura até ser desconectada. Você pode escolher um prazo ou reduzir o acesso em **Limitar esta conexão**. O CLI guarda a delegação no cofre do sistema. O comando `opensocial` acompanha o instalador.

```sh
opensocial login
opensocial doctor --json
opensocial accounts list --json
```

Em outra instalação, selecione a mesma origem com `--url` ou `OPENSOCIAL_URL` nos comandos seguintes. Uma delegação existente em `OPENSOCIAL_TOKEN` tem precedência sobre o cofre. Confira `agents_connection`, o fuso do workspace e `projects_list`. Guarde `accountId`, `projectId`, @, rede e `expiresAt`. Em **Configurações → Integrações → Limitar acesso**, o titular pode restringir as ações e contas para todas as ferramentas, inclusive as já conectadas. **Restaurar acesso padrão** volta a usar a autorização original de cada conexão.

## Instruções da IA

Instale o conector e as skills no cliente com `opensocial agents setup codex`, `opensocial agents setup claude` ou `opensocial agents setup antigravity`. Consulte `opensocial skills list` e selecione o guia para a tarefa. Consulte o artigo `publish` para o formato completo do CLI de publicação. Clientes MCP também podem ler essas instruções como recursos em `opensocial://skills/{name}`, por exemplo `opensocial://skills/opensocial-tt-caption-writer`.

Para agendar, use `publications_suggest_time` para cada conta e o fuso do workspace. Mostre o vídeo, a conta, a legenda final e o horário ao titular. Após a confirmação, envie a data revisada a `publications_schedule` com `mode: best`, a versão atual e uma chave estável para essa intenção. Entregue o link de revisão do TikTok ao usuário. Reserve o modo imediato para pedidos explícitos. Para métricas, consulte `analytics_list` ou `analytics_publication_counts` e identifique origem, período e disponibilidade.

## MCP remoto e local

No cliente MCP HTTP, cadastre a URL do estúdio terminada em `/mcp` e conclua o OAuth com PKCE. No Codex local, configure o trecho TOML abaixo com seus caminhos absolutos. Inicie uma sessão nova, liste as ferramentas e chame `agents_connection`. O teste HTTP do `doctor` e a presença do conector na sessão são verificações distintas.

```toml
[mcp_servers.opensocial]
command = "opensocial"
args = ["mcp"]

[mcp_servers.opensocial.env]
OPENSOCIAL_MEDIA_ROOT = "/path/to/videos"
```

Use `resources/list` e `resources/read` ou chame `docs_search` com `{"query":"agendar","lang":"pt-BR"}` e `docs_read` com `{"id":"campaign","lang":"pt-BR"}`. A pasta autorizada habilita `media_upload_file`, `batches_plan_file` e `batches_upload_file` no MCP local. No MCP HTTP os arquivos chegam por upload à URL temporária da instalação.

## Enviar arquivos pelo MCP local

Defina `OPENSOCIAL_MEDIA_ROOT` com a pasta de mídias e reinicie o conector. Os caminhos abaixo partem dessa pasta. Use uma delegação com acesso a mídias. Agendar também requer permissão de publicação nas contas escolhidas.

1. Para um arquivo, chame `media_upload_file` com `{"path":"video-01.mp4","projectId":"PROJECT_ID","requestKey":"upload-video-01"}`. Leia o JSON em `content[0].text` e guarde o ID da mídia. Para repetir o envio, use a mesma chave.
2. Antes de agendar um lote, chame `batches_plan_file` com `{"path":"campaign.json"}`. A propriedade `structuredContent` contém o manifesto normalizado e o plano. Confira cada destino e envie o manifesto retornado a `batches_register` quando quiser registrá-lo.
3. Chame `batches_upload_file` com `{"path":"video-01.mp4","batchId":"BATCH_UUID","itemId":"video-01"}`. O resultado traz `mediaId` e `state: ready`. Repita por item e agende cada destino seguindo o guia de campanhas. Se o arquivo estiver indisponível, confira a pasta autorizada e o nome do arquivo. Se alterar o manifesto, gere outro identificador de lote.

## Consultar offline

```sh
opensocial docs list --lang pt-BR
opensocial docs search agendar --lang pt-BR --json
opensocial docs read campaign --lang pt-BR
opensocial docs path campaign --lang pt-BR
```

Se o MCP estiver ausente, consulte o manual pelo CLI e confira a configuração. Se a delegação expirou, refaça o login e consulte o lote existente pelo ID.

## Auditar a entrega

Use `opensocial login --url <origem> --scopes read --no-browser --json`. A primeira linha contém o endereço de consentimento. Mantenha o comando aberto enquanto o titular confirma a conexão. A última linha confirma a conexão e a validade. No Codex, chame `agents_connection` na própria conversa para conferir se o conector está carregado.

`opensocial delivery health --json` informa o último sinal do publicador, o último despacho, a disponibilidade do armazenamento e os alertas de atraso ou revisão. O painel exibe esses alertas em **Visão geral**. `doctor --json` também distingue credencial ausente, expirada e permissão insuficiente.

```sh
opensocial publications list --from 2026-11-24T00:00:00-03:00 --to 2026-11-25T00:00:00-03:00 --account ID_DA_CONTA --limit 50 --json
opensocial publications get ID_DA_PUBLICACAO --json
opensocial accounts posts --account ID_DA_CONTA --from 2026-11-24T00:00:00-03:00 --to 2026-11-27T00:00:00-03:00 --json
```

O período usa o horário efetivo e exclui o instante final. A lista inclui publicações avulsas e lotes. O resumo conta todo o período, inclusive os itens além da página. `coverage` indica se a delegação restringe as contas. No MCP e na REST, use `publications_list`, `publications_summary`, `publications_get`, `delivery_health` e `accounts_remote_posts`.

Confira a etapa, o horário original, a próxima execução e as ações em `diagnosis`. Uma causa nula indica que falta evidência. Use `publications_reconcile` quando `canReconcile` estiver ativo. A consulta pode indicar que o titular precisa continuar o envio existente. Quando a resposta for incerta e faltar referência, abra `reviewUrl`. O titular pode vincular um vídeo encontrado na conta ou confirmar a ausência antes de repetir com o mesmo ID. Repetir um envio incerto pode duplicar o post.

A consulta remota usa uma página por chamada. Passe `next` como `--cursor` até terminar. O TikTok mostra vídeos públicos com a permissão `video.list`. A autorização para publicação e o consentimento por vídeo são independentes. Resultados vazios ou parciais exigem conferência da conta.

Para auditar pela grade original após uma redistribuição, acrescente `--time-basis original`. O filtro padrão usa a grade efetiva.
