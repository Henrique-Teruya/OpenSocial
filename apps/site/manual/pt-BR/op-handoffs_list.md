# handoffs_list

Ver ações delegadas aguardando o titular.

REST · `POST /api/v1/operations/handoffs_list` · MCP · `handoffs_list`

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
      "id": {
        "type": "string"
      },
      "status": {
        "type": "string"
      },
      "operation": {
        "type": "string"
      },
      "input": {}
    },
    "required": [
      "id",
      "status",
      "operation",
      "input"
    ],
    "additionalProperties": {}
  }
}
~~~
