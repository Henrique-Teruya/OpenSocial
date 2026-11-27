# agents_list

Consultar delegações, escopos e expiração.

REST · `POST /api/v1/operations/agents_list` · MCP · `agents_list`

Permissão necessária · `admin`. Esta operação consulta dados.

## Exemplo de entrada

~~~json
{}
~~~

O REST retorna a saída abaixo diretamente. No MCP leia structuredContent.result. Consulte o contrato atual em /api/v1/openapi.json.

Em 401 confira a validade da credencial. Em 403 confira papel, escopos e contas. Em 409 releia o registro antes de tentar novamente.

## JSON Schema · Entrada

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {},
  "additionalProperties": false
}
~~~

## JSON Schema · Saída

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "array",
  "items": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string"
      },
      "name": {
        "type": "string"
      },
      "scopes": {
        "type": "array",
        "items": {
          "type": "string"
        }
      },
      "accounts": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          {
            "type": "null"
          }
        ]
      },
      "expires_at": {
        "type": [
          "string",
          "null"
        ]
      },
      "revoked": {
        "type": "boolean"
      }
    },
    "required": [
      "id",
      "name",
      "scopes",
      "accounts",
      "expires_at",
      "revoked"
    ],
    "additionalProperties": {}
  }
}
~~~
