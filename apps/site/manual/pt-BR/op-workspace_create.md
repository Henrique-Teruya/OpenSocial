# workspace_create

Criar workspace com projeto inicial.

REST · `POST /api/v1/operations/workspace_create` · MCP · `workspace_create`

Permissão necessária · `admin`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

Uma chamada delegada cria um pedido de revisão do titular. Acompanhe o resultado pelo ID do pedido.

## Exemplo de entrada

~~~json
{
  "name": "Atlas",
  "timezone": "America/Sao_Paulo"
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
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 140
    },
    "timezone": {
      "type": "string",
      "maxLength": 80
    }
  },
  "required": [
    "name",
    "timezone"
  ],
  "additionalProperties": false
}
~~~

## JSON Schema · Saída

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "anyOf": [
    {
      "type": "object",
      "properties": {
        "id": {
          "type": "string"
        }
      },
      "required": [
        "id"
      ],
      "additionalProperties": {}
    },
    {
      "type": "object",
      "properties": {
        "id": {
          "type": "string"
        },
        "status": {
          "type": "string",
          "const": "action_required"
        },
        "reason": {
          "type": "string"
        },
        "url": {
          "type": "string"
        }
      },
      "required": [
        "id",
        "status",
        "reason",
        "url"
      ],
      "additionalProperties": {}
    }
  ]
}
~~~
