# media_begin

Preparar envio de mídia e devolver URL temporária para PUT binário.

REST · `POST /api/v1/operations/media_begin` · MCP · `media_begin`

Permissão necessária · `media`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

## Exemplo de entrada

~~~json
{
  "projectId": "PROJECT_ID",
  "name": "Atlas"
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
    "projectId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 140
    }
  },
  "required": [
    "projectId",
    "name"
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
    "uploadUrl": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "uploadUrl"
  ],
  "additionalProperties": {}
}
~~~
