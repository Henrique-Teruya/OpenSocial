# accounts_set_publishing_windows

Definir horários diários preferidos da conta, no fuso escolhido ao agendar. Uma lista vazia restaura a estimativa padrão.

REST · `POST /api/v1/operations/accounts_set_publishing_windows` · MCP · `accounts_set_publishing_windows`

Permissão necessária · `publish`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

## Exemplo de entrada

~~~json
{
  "accountId": "ACCOUNT_ID",
  "windows": [
    "12:00",
    "18:00"
  ]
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
    "accountId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "windows": {
      "maxItems": 24,
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
      }
    }
  },
  "required": [
    "accountId",
    "windows"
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
    "accountId": {
      "type": "string"
    },
    "windows": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "accountId",
    "windows"
  ],
  "additionalProperties": {}
}
~~~
