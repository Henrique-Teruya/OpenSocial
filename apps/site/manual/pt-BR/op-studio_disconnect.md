# studio_disconnect

Desconectar uma IA e retirar seus modelos do chat.

REST · `POST /api/v1/operations/studio_disconnect` · MCP · `studio_disconnect`

Permissão necessária · `read`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

## Exemplo de entrada

~~~json
{
  "provider": "codex"
}
~~~

O REST retorna a saída abaixo diretamente. No MCP leia structuredContent.result. Consulte o contrato atual em /api/v1/openapi.json.

Em 401 confira a validade da credencial. Em 403 confira papel, escopos e contas. Em 409 releia o registro antes de tentar novamente.

## JSON Schema · Entrada

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "provider": {
      "type": "string",
      "enum": [
        "codex",
        "claude",
        "antigravity"
      ]
    }
  },
  "required": [
    "provider"
  ],
  "additionalProperties": false
}
~~~

## JSON Schema · Saída

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "provider": {
      "type": "string",
      "enum": [
        "codex",
        "claude",
        "antigravity"
      ]
    },
    "status": {
      "type": "string"
    }
  },
  "required": [
    "provider",
    "status"
  ],
  "additionalProperties": {}
}
~~~
