# workspace_integration_limits

Definir os limites opcionais das ferramentas conectadas ao estúdio.

REST · `POST /api/v1/operations/workspace_integration_limits` · MCP · `workspace_integration_limits`

Permissão necessária · `admin`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

## Exemplo de entrada

~~~json
{
  "scopes": [
    "read"
  ],
  "accounts": null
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
    "scopes": {
      "anyOf": [
        {
          "maxItems": 7,
          "type": "array",
          "items": {
            "type": "string",
            "enum": [
              "read",
              "projects",
              "media",
              "accounts",
              "publish",
              "analytics",
              "admin"
            ]
          }
        },
        {
          "type": "null"
        }
      ]
    },
    "accounts": {
      "anyOf": [
        {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          }
        },
        {
          "type": "null"
        }
      ]
    }
  },
  "required": [
    "scopes",
    "accounts"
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
    "id": {
      "type": "string"
    },
    "integration_scopes": {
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
    "integration_accounts": {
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
    }
  },
  "required": [
    "id",
    "integration_scopes",
    "integration_accounts"
  ],
  "additionalProperties": {}
}
~~~
