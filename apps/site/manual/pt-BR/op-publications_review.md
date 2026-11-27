# publications_review

Registrar a conferência do titular e vincular um resultado ou retomar o mesmo destino.

REST · `POST /api/v1/operations/publications_review` · MCP · `publications_review`

Permissão necessária · `publish`. Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.

## Exemplo de entrada

~~~json
{
  "id": "RECORD_ID",
  "version": 1,
  "decision": "retry_absent",
  "confirm": true,
  "timezone": "America/Sao_Paulo"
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
    },
    "version": {
      "type": "integer",
      "minimum": -9007199254740991,
      "maximum": 9007199254740991
    },
    "decision": {
      "type": "string",
      "enum": [
        "link",
        "retry_absent",
        "resume",
        "revise"
      ]
    },
    "receipt": {
      "type": "string",
      "maxLength": 5000
    },
    "confirm": {
      "type": "boolean",
      "const": true
    },
    "timezone": {
      "type": "string",
      "maxLength": 80
    },
    "at": {
      "type": "string",
      "format": "date-time",
      "pattern": "^(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))T(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?(?:Z|([+-](?:[01]\\d|2[0-3]):[0-5]\\d)))$"
    },
    "tiktokConsent": {
      "type": "boolean",
      "const": true
    },
    "tiktok": {
      "type": "object",
      "properties": {
        "privacy": {
          "type": "string",
          "enum": [
            "PUBLIC_TO_EVERYONE",
            "FOLLOWER_OF_CREATOR",
            "MUTUAL_FOLLOW_FRIENDS",
            "SELF_ONLY"
          ]
        },
        "comment": {
          "type": "boolean"
        },
        "duet": {
          "type": "boolean"
        },
        "stitch": {
          "type": "boolean"
        },
        "commercial": {
          "type": "boolean"
        },
        "ownBrand": {
          "type": "boolean"
        },
        "brandedContent": {
          "type": "boolean"
        },
        "aiGenerated": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "version",
    "decision",
    "confirm",
    "timezone"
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
    }
  },
  "required": [
    "id",
    "status",
    "version"
  ],
  "additionalProperties": {}
}
~~~
