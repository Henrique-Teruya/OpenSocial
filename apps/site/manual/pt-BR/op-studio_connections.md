# studio_connections

Listar os modelos das IAs conectadas e a presença da ponte.

REST · `POST /api/v1/operations/studio_connections` · MCP · `studio_connections`

Permissão necessária · `read`. Esta operação consulta dados.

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
      "provider": {
        "type": "string",
        "enum": [
          "codex",
          "claude",
          "antigravity"
        ]
      },
      "models": {
        "minItems": 1,
        "maxItems": 200,
        "type": "array",
        "items": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string",
              "minLength": 1,
              "maxLength": 160,
              "pattern": "^[\\w./:-]+$"
            },
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 160
            }
          },
          "required": [
            "id",
            "name"
          ],
          "additionalProperties": false
        }
      },
      "online": {
        "type": "boolean"
      }
    },
    "required": [
      "provider",
      "models",
      "online"
    ],
    "additionalProperties": {}
  }
}
~~~
