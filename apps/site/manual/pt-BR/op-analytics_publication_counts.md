# analytics_publication_counts

Consultar os totais atuais de visualizações, curtidas e comentários de uma publicação.

REST · `POST /api/v1/operations/analytics_publication_counts` · MCP · `analytics_publication_counts`

Permissão necessária · `analytics`. Esta operação consulta dados.

## Exemplo de entrada

~~~json
{
  "publicationId": "PUBLICATION_ID"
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
    "publicationId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    }
  },
  "required": [
    "publicationId"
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
    "views": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 0,
          "maximum": 9007199254740991
        },
        {
          "type": "null"
        }
      ]
    },
    "likes": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 0,
          "maximum": 9007199254740991
        },
        {
          "type": "null"
        }
      ]
    },
    "comments": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 0,
          "maximum": 9007199254740991
        },
        {
          "type": "null"
        }
      ]
    },
    "state": {
      "type": "string",
      "enum": [
        "available",
        "unavailable",
        "authorization_required",
        "not_published"
      ]
    },
    "savedAt": {
      "type": "string"
    }
  },
  "required": [
    "views",
    "likes",
    "comments",
    "state"
  ],
  "additionalProperties": false
}
~~~
