# delivery_health

Inspect worker activity, overdue deliveries and alerts.

REST · `POST /api/v1/operations/delivery_health` · MCP · `delivery_health`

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
  "type": "object",
  "properties": {
    "state": {
      "type": "string"
    },
    "heartbeatAt": {
      "type": [
        "string",
        "null"
      ]
    },
    "lastDispatchAt": {
      "type": [
        "string",
        "null"
      ]
    },
    "storageReady": {
      "type": [
        "boolean",
        "null"
      ]
    },
    "overdue": {
      "type": "number"
    },
    "oldest_at": {
      "type": [
        "string",
        "null"
      ]
    },
    "oldestDelaySeconds": {
      "type": "number"
    },
    "alerts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "account_id": {
            "type": "string"
          },
          "kind": {
            "type": "string"
          },
          "since": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "account_id",
          "kind",
          "since"
        ],
        "additionalProperties": {}
      }
    },
    "coverage": {
      "type": "string"
    }
  },
  "required": [
    "state",
    "heartbeatAt",
    "lastDispatchAt",
    "storageReady",
    "overdue",
    "oldest_at",
    "oldestDelaySeconds",
    "alerts",
    "coverage"
  ],
  "additionalProperties": {}
}
~~~
