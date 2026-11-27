# docs_search

Buscar guias e operações no manual desta instalação.

REST · `POST /api/v1/operations/docs_search` · MCP · `docs_search`

Permissão necessária · `read`. Esta operação consulta dados.

## Exemplo de entrada

~~~json
{
  "query": "agendar",
  "lang": "pt-BR"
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
    "query": {
      "default": "",
      "type": "string",
      "maxLength": 500
    },
    "lang": {
      "default": "pt-BR",
      "type": "string",
      "enum": [
        "pt-BR",
        "en"
      ]
    },
    "limit": {
      "default": 20,
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    }
  },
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
        "type": "string",
        "pattern": "^[a-z][a-z0-9_-]{0,100}$"
      },
      "lang": {
        "type": "string",
        "enum": [
          "pt-BR",
          "en"
        ]
      },
      "title": {
        "type": "string"
      },
      "summary": {
        "type": "string"
      },
      "url": {
        "type": "string"
      },
      "uri": {
        "type": "string"
      }
    },
    "required": [
      "id",
      "lang",
      "title",
      "summary",
      "url",
      "uri"
    ],
    "additionalProperties": false
  }
}
~~~
