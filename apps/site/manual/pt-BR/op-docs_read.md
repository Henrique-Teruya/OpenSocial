# docs_read

Ler um artigo do manual em Markdown.

REST · `POST /api/v1/operations/docs_read` · MCP · `docs_read`

Permissão necessária · `read`. Esta operação consulta dados.

## Exemplo de entrada

~~~json
{
  "id": "agents",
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
    "id": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_-]{0,100}$"
    },
    "lang": {
      "default": "pt-BR",
      "type": "string",
      "enum": [
        "pt-BR",
        "en"
      ]
    }
  },
  "required": [
    "id"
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
    },
    "markdown": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "lang",
    "title",
    "summary",
    "url",
    "uri",
    "markdown"
  ],
  "additionalProperties": false
}
~~~
