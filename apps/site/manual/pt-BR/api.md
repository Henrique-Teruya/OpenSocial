# Usar a API do estúdio

Descubra o contrato da instalação e execute a mesma operação oferecida no MCP.

![Catálogo de operações](../media/api.webp)

No desktop, execute `opensocial profile show` e copie o valor de `origin` para a variável STUDIO do exemplo.

```sh
STUDIO=http://localhost:3000
curl -fsS "$STUDIO/api/v1/info"
curl -fsS "$STUDIO/api/v1/openapi.json"
curl -fsS -X POST "$STUDIO/api/v1/operations/accounts_list" \
  -H "Authorization: Bearer $OPENSOCIAL_TOKEN" \
  -H 'Content-Type: application/json' -d '{"verify":true}'
```

O exemplo REST usa uma delegação já autorizada no ambiente. `GET /api/v1/catalog` exige autenticação e descreve cada operação, permissão, entrada e saída. `POST /api/v1/operations/<nome>` recebe o objeto de entrada diretamente. No MCP use `tools/call` e leia `structuredContent.result` para as operações compartilhadas.

Para cada gravação, crie uma chave por intenção e reutilize-a com os mesmos argumentos em caso de repetição. Envie `Idempotency-Key` no REST ou `requestKey` nos argumentos MCP. No upload, `media_begin` retorna `id` e `uploadUrl`. Faça PUT dos bytes com `Content-Type: application/octet-stream` na URL recebida e consulte `media_preview`. Guarde IDs e proteja URLs temporárias e credenciais.

Para paginação use `limit` e `offset` nas operações que os aceitam. Em falhas, examine `code`, `message` e `operation`. HTTP 401 pede conferir a delegação. Em 403, verifique papel, escopos e contas. Em conflito de versão, releia a publicação. Resultado remoto incerto exige conferência na rede antes de uma nova tentativa.
