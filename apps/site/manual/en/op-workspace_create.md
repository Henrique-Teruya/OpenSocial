# workspace_create

Create a workspace with its display time zone.

REST · `POST /api/v1/operations/workspace_create` · MCP · `workspace_create`

Required scope · `admin`. Send Idempotency-Key in REST or requestKey in MCP. Replace example IDs and times before running.

A delegated call creates a handoff for owner review. Follow its ID to check the outcome.

## Example request body

~~~json
{
  "name": "Atlas",
  "timezone": "America/Sao_Paulo"
}
~~~

REST returns the output below directly. In MCP read structuredContent.result. Check the current installation at /api/v1/openapi.json.

For 401 check credential validity. For 403 inspect the role, scopes and selected accounts. For 409 reread the record before retrying.

## JSON Schema · Input

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 140
    },
    "timezone": {
      "type": "string",
      "maxLength": 80
    }
  },
  "required": [
    "name",
    "timezone"
  ],
  "additionalProperties": false
}
~~~

## JSON Schema · Output

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "anyOf": [
    {
      "type": "object",
      "properties": {
        "id": {
          "type": "string"
        }
      },
      "required": [
        "id"
      ],
      "additionalProperties": {}
    },
    {
      "type": "object",
      "properties": {
        "id": {
          "type": "string"
        },
        "status": {
          "type": "string",
          "const": "action_required"
        },
        "reason": {
          "type": "string"
        },
        "url": {
          "type": "string"
        }
      },
      "required": [
        "id",
        "status",
        "reason",
        "url"
      ],
      "additionalProperties": {}
    }
  ]
}
~~~
