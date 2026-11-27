# publications_get

Detalhar publicação, tentativas e resultado remoto.

REST · `POST /api/v1/operations/publications_get` · MCP · `publications_get`

Permissão necessária · `read`. Esta operação consulta dados.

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
    "version": {
      "type": "number"
    },
    "account_id": {
      "type": "string"
    },
    "group_id": {
      "type": "string"
    },
    "diagnosis": {
      "type": "object",
      "properties": {
        "firstRequestAt": {
          "type": [
            "string",
            "null"
          ]
        },
        "lastCheckedAt": {
          "type": [
            "string",
            "null"
          ]
        },
        "reviewUrl": {
          "type": [
            "string",
            "null"
          ]
        },
        "stage": {
          "type": [
            "string",
            "null"
          ]
        },
        "cause": {
          "type": [
            "string",
            "null"
          ]
        },
        "attemptId": {
          "type": [
            "string",
            "null"
          ]
        },
        "originalDueAt": {
          "type": [
            "string",
            "null"
          ]
        },
        "effectiveDueAt": {
          "type": [
            "string",
            "null"
          ]
        },
        "delaySeconds": {
          "type": [
            "number",
            "null"
          ]
        },
        "nextAt": {
          "type": [
            "string",
            "null"
          ]
        },
        "canRetry": {
          "type": "boolean"
        },
        "canRevise": {
          "type": "boolean"
        },
        "canReconcile": {
          "type": "boolean"
        },
        "canResume": {
          "type": "boolean"
        },
        "needsReview": {
          "type": "boolean"
        },
        "action": {
          "type": [
            "string",
            "null"
          ]
        }
      },
      "required": [
        "firstRequestAt",
        "lastCheckedAt",
        "reviewUrl",
        "stage",
        "cause",
        "attemptId",
        "originalDueAt",
        "effectiveDueAt",
        "delaySeconds",
        "nextAt",
        "canRetry",
        "canRevise",
        "canReconcile",
        "canResume",
        "needsReview",
        "action"
      ],
      "additionalProperties": {}
    },
    "platform": {
      "type": "string"
    },
    "account_name": {
      "type": "string"
    },
    "account_handle": {
      "type": [
        "string",
        "null"
      ]
    },
    "media_name": {
      "type": "string"
    },
    "payload": {
      "type": "object",
      "properties": {
        "caption": {
          "type": "string"
        }
      },
      "required": [
        "caption"
      ],
      "additionalProperties": {}
    },
    "due_at": {
      "type": [
        "string",
        "null"
      ]
    },
    "remote_id": {
      "type": [
        "string",
        "null"
      ]
    },
    "confirmed_at": {
      "type": [
        "string",
        "null"
      ]
    },
    "error_code": {
      "type": [
        "string",
        "null"
      ]
    },
    "attempts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "state": {
            "type": "string"
          },
          "detail": {
            "type": [
              "string",
              "null"
            ]
          },
          "created_at": {
            "type": "string"
          },
          "attempt_id": {
            "type": [
              "string",
              "null"
            ]
          },
          "source": {
            "type": [
              "string",
              "null"
            ]
          },
          "code": {
            "type": [
              "string",
              "null"
            ]
          },
          "http_status": {
            "type": [
              "number",
              "null"
            ]
          },
          "support_id": {
            "type": [
              "string",
              "null"
            ]
          },
          "next_at": {
            "type": [
              "string",
              "null"
            ]
          }
        },
        "required": [
          "state",
          "detail",
          "created_at",
          "attempt_id",
          "source",
          "code",
          "http_status",
          "support_id",
          "next_at"
        ],
        "additionalProperties": {}
      }
    }
  },
  "required": [
    "id",
    "status",
    "version",
    "account_id",
    "group_id",
    "diagnosis",
    "platform",
    "account_name",
    "account_handle",
    "media_name",
    "payload",
    "due_at",
    "remote_id",
    "confirmed_at",
    "error_code",
    "attempts"
  ],
  "additionalProperties": {}
}
~~~
