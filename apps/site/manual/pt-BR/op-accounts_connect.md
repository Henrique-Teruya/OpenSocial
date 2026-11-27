# accounts_connect

Iniciar autorização oficial ou reconexão pelo titular.

REST · `POST /api/v1/operations/accounts_connect` · MCP · `accounts_connect`

Permissão necessária · `accounts`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

## Exemplo de entrada

~~~json
{
  "platform": "youtube"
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
    "platform": {
      "type": "string",
      "enum": [
        "youtube",
        "instagram",
        "tiktok"
      ]
    },
    "accountId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "externalBrowser": {
      "type": "boolean"
    }
  },
  "required": [
    "platform"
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
    "status": {
      "type": "string"
    },
    "url": {
      "type": "string"
    },
    "userCode": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "status",
    "url"
  ],
  "additionalProperties": {}
}
~~~
