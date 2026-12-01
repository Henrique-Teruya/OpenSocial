# studio_pair_start

Begin pairing a local AI provider with the studio.

REST · `POST /api/v1/operations/studio_pair_start` · MCP · `studio_pair_start`

Required scope · `read`. Send Idempotency-Key in REST or requestKey in MCP. Replace example IDs and times before running.

## Example request body

~~~json
{
  "provider": "codex"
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
    "provider": {
      "type": "string",
      "enum": [
        "codex",
        "claude",
        "antigravity"
      ]
    }
  },
  "required": [
    "provider"
  ],
  "additionalProperties": false
}
~~~

## JSON Schema · Output

~~~json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "ticket": {
      "type": "string"
    }
  },
  "required": [
    "ticket"
  ],
  "additionalProperties": {}
}
~~~
