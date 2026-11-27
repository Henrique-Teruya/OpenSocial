# publications_edit

Editar o texto e configurações de um rascunho.

REST · `POST /api/v1/operations/publications_edit` · MCP · `publications_edit`

Permissão necessária · `publish`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

## Exemplo de entrada

~~~json
{
  "id": "RECORD_ID",
  "version": 1,
  "caption": "Atlas"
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
      "minLength": 1,
      "maxLength": 128
    },
    "version": {
      "type": "integer",
      "minimum": -9007199254740991,
      "maximum": 9007199254740991
    },
    "caption": {
      "type": "string",
      "maxLength": 12000
    },
    "title": {
      "type": "string",
      "maxLength": 200
    },
    "visibility": {
      "type": "string",
      "enum": [
        "public",
        "unlisted",
        "private"
      ]
    },
    "coverMs": {
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "madeForKids": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "version",
    "caption"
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
    "version": {
      "type": "number"
    },
    "payload": {
      "type": "object",
      "properties": {
        "caption": {
          "type": "string"
        }
      },
      "required": [
        "caption"
      ],
      "additionalProperties": {}
    }
  },
  "required": [
    "id",
    "version",
    "payload"
  ],
  "additionalProperties": {}
}
~~~
