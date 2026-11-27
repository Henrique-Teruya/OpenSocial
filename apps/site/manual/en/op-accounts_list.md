# accounts_list

List connected accounts, public handles and publishing capabilities.

REST · `POST /api/v1/operations/accounts_list` · MCP · `accounts_list`

Required scope · `read`. This operation reads data.

## Example request body

~~~json
{
  "verify": true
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
    "verify": {
      "default": false,
      "type": "boolean"
    }
  },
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
      "id": {
        "type": "string"
      },
      "name": {
        "type": "string"
      },
      "platform": {
        "type": "string"
      },
      "remote_id": {
        "type": "string"
      },
      "handle": {
        "type": [
          "string",
          "null"
        ]
      },
      "status": {
        "type": "string"
      },
      "capabilities": {
        "type": "object",
        "properties": {
          "connected": {
            "type": "boolean"
          },
          "publish": {
            "type": "boolean"
          },
          "analytics": {
            "type": "boolean"
          },
          "nativeSchedule": {
            "type": "boolean"
          },
          "simulation": {
            "type": "boolean"
          }
        },
        "required": [
          "connected",
          "publish",
          "analytics",
          "nativeSchedule",
          "simulation"
        ],
        "additionalProperties": {}
      },
      "diagnosis": {
        "type": "object",
        "properties": {
          "publish": {
            "type": "boolean"
          },
          "schedule": {
            "type": "boolean"
          },
          "verification": {
            "type": "string"
          },
          "mode": {
            "type": [
              "string",
              "null"
            ]
          },
          "publicPosting": {
            "type": [
              "boolean",
              "null"
            ]
          },
          "ownerConsentRequired": {
            "type": "boolean"
          },
          "remoteListing": {
            "type": [
              "string",
              "null"
            ]
          },
          "blocked": {
            "anyOf": [
              {
                "type": "object",
                "properties": {
                  "code": {
                    "type": "string"
                  },
                  "message": {
                    "type": "string"
                  },
                  "action": {
                    "type": "string"
                  },
                  "operation": {
                    "type": "string"
                  }
                },
                "required": [
                  "code",
                  "message",
                  "action",
                  "operation"
                ],
                "additionalProperties": {}
              },
              {
                "type": "null"
              }
            ]
          },
          "confirmation": {
            "type": [
              "string",
              "null"
            ]
          }
        },
        "required": [
          "publish",
          "schedule",
          "verification",
          "mode",
          "blocked",
          "confirmation"
        ],
        "additionalProperties": {}
      }
    },
    "required": [
      "id",
      "name",
      "platform",
      "remote_id",
      "handle",
      "status",
      "capabilities",
      "diagnosis"
    ],
    "additionalProperties": {}
  }
}
~~~
