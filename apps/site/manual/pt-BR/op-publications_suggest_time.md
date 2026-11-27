# publications_suggest_time

Sugerir um horário futuro livre da conta, informando a origem da sugestão, o fuso e a amostra utilizada.

REST · `POST /api/v1/operations/publications_suggest_time` · MCP · `publications_suggest_time`

Permissão necessária · `read`. Esta operação consulta dados.

## Exemplo de entrada

~~~json
{
  "accountId": "ACCOUNT_ID",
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
    "accountId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "timezone": {
      "type": "string",
      "maxLength": 80
    },
    "after": {
      "type": "string",
      "format": "date-time",
      "pattern": "^(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))T(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?(?:Z|([+-](?:[01]\\d|2[0-3]):[0-5]\\d)))$"
    }
  },
  "required": [
    "accountId",
    "timezone"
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
    "timezone": {
      "type": "string"
    },
    "at": {
      "type": "string"
    },
    "source": {
      "type": "string",
      "enum": [
        "history",
        "preferences",
        "estimate"
      ]
    },
    "sampleSize": {
      "type": "number"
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
    "timezone",
    "at",
    "source",
    "sampleSize",
    "windows"
  ],
  "additionalProperties": {}
}
~~~
