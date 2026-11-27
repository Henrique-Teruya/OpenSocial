# studio_connections

List paired AI providers, available models and online status.

REST · `POST /api/v1/operations/studio_connections` · MCP · `studio_connections`

Required scope · `read`. This operation reads data.

## Example request body

~~~json
{}
~~~

REST returns the output below directly. In MCP read structuredContent.result. Check the current installation at /api/v1/openapi.json.

For 401 check credential validity. For 403 inspect the role, scopes and selected accounts. For 409 reread the record before retrying.

## JSON Schema · Input

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {},
  "additionalProperties": false
}
~~~

## JSON Schema · Output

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
