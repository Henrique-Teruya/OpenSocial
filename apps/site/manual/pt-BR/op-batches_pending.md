# batches_pending

Listar os lotes que aguardam aprovação do titular.

REST · `POST /api/v1/operations/batches_pending` · MCP · `batches_pending`

Permissão necessária · `admin`. Esta operação consulta dados.

## Exemplo de entrada

~~~json
{}
~~~

O REST retorna a saída abaixo diretamente. No MCP leia structuredContent.result. Consulte o contrato atual em /api/v1/openapi.json.

Em 401 confira a validade da credencial. Em 403 confira papel, escopos e contas. Em 409 releia o registro antes de tentar novamente.

## JSON Schema · Entrada

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {},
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
      "batchId": {
        "type": "string"
      },
      "createdAt": {
        "type": "string"
      },
      "pending": {
        "type": "number"
      }
    },
    "required": [
      "batchId",
      "createdAt",
      "pending"
    ],
    "additionalProperties": {}
  }
}
~~~
