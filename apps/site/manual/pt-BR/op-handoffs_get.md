# handoffs_get

Acompanhar confirmação humana por ID.

REST · `POST /api/v1/operations/handoffs_get` · MCP · `handoffs_get`

Permissão necessária · `admin`. Esta operação consulta dados.

## Exemplo de entrada

~~~json
{
  "id": "RECORD_ID"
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
      "type": "string"
    },
    "status": {
      "type": "string"
    },
    "operation": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "status",
    "operation"
  ],
  "additionalProperties": {}
}
~~~
