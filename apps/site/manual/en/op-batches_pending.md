# batches_pending

List batches awaiting owner review.

REST · `POST /api/v1/operations/batches_pending` · MCP · `batches_pending`

Required scope · `admin`. This operation reads data.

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
