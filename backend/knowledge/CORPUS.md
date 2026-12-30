# Controlled guide corpus

This file is the checklist for a later isolated test. It does not approve any guide, and nothing in this repository has been ingested.

`backend/knowledge/corpus.template.json` has four empty slots. There is no approved source text in the repo. Do not invent a URL, a permission note, a verification decision, or a publication decision.

## Corpus record

Each item in `sources` needs:

| Field | Rule |
| --- | --- |
| `sourceUrl` | `http` or `https` URL. No username, password, or fragment. The validator canonicalizes host case and a trailing slash. |
| `title` | Required. At most 180 characters. |
| `destination` | Required. At most 80 characters. Retrieval matches this string exactly. |
| `language` | Required. At most 12 characters. Stored lowercase. |
| `licenseNote` | Required. At most 500 characters. State the permission you actually have for this use. |
| `verificationStatus` | `pending` until a person has checked the source. Ingestion accepts only `verified`. |
| `text` | The guide text you are allowed to index. Not a summary written to fill the file. |

`publicationStatus` must not appear in the file. Ingestion stores `unpublished`. A separate command publishes one URL after you approve it.

Copy the template to `backend/knowledge/corpus.approved.json` only after those fields are real. Do not commit that copy if it contains material you do not want in git.

## Validate before any ingest flag

From `backend`:

```powershell
node scripts/validateKnowledgeCorpus.js knowledge/corpus.template.json
```

The template exits 1. That is the expected result until the placeholders are replaced.

```powershell
node scripts/validateKnowledgeCorpus.js knowledge/corpus.approved.json
```

A passing run prints each canonical `sourceUrl`, `contentHash`, and `chunkCount`. It does not contact MongoDB, Qdrant, or an embedding provider.

## Isolated Qdrant

Use a container and volume that are not the application database. Bind it to localhost.

```powershell
docker run --name tripsahayata-qdrant-test --rm -p 127.0.0.1:6333:6333 -v tripsahayata-qdrant-test:/qdrant/storage qdrant/qdrant
```

Readiness:

```powershell
curl.exe http://127.0.0.1:6333/readyz
```

Stop it with `docker stop tripsahayata-qdrant-test`. The named volume remains until you remove it with `docker volume rm tripsahayata-qdrant-test`.

## Local and cloud are different databases

Every Qdrant call uses `QDRANT_URL`, optional `QDRANT_API_KEY`, and `QDRANT_COLLECTION`. There is no local or cloud host in the application code. Switching means changing those variables and restarting the process.

A local collection and a Qdrant Cloud collection do not share points. Ingesting locally does not fill production, and pointing `QDRANT_URL` at Cloud does not copy, overwrite, or delete the local volume. Production data has to be ingested again, into the Cloud collection, from the same approved file.

Leave `QDRANT_API_KEY` unset for the local container. For Cloud, set it to the cluster secret in the deployment environment. Do not put that secret in source code or in the frontend.

Create the collection before ingestion. `scripts/ingestKnowledge.js` counts points before `ensureCollection()`. A missing collection fails that count, so ingestion does not create it. If the collection already exists, ingest uses it and does not recreate it. When `ensureCollection()` runs and the stored vector size differs from the embedding dimensions, it stops with `QDRANT_DIMENSION_MISMATCH` and leaves the collection in place. `QDRANT_CREATE_COLLECTION` sends a create request only when `ensureCollection()` is called, Qdrant returns HTTP 404, and the flag is the exact string `true`. Leave that flag unset or `false`.

`EMBEDDING_PROVIDER` is `gemini` or `openai`. `EMBEDDING_MODEL` and `EMBEDDING_DIMENSIONS` stay as they are. An unknown provider or a dimension that is not a positive integer fails before any request. The embedding key stays in `GEMINI_API_KEY` or `OPENAI_API_KEY` on the server.

## Ingest only an approved file

Leave `KNOWLEDGE_INGEST_ENABLED` and `KNOWLEDGE_RETRIEVAL_ENABLED` unset in the application environment. Set them only in this test shell, and point MongoDB at a test database rather than the application database.

Local shell:

```powershell
$env:KNOWLEDGE_INGEST_ENABLED = "true"
$env:KNOWLEDGE_RETRIEVAL_ENABLED = "false"
$env:QDRANT_URL = "http://127.0.0.1:6333"
Remove-Item Env:QDRANT_API_KEY -ErrorAction SilentlyContinue
$env:QDRANT_COLLECTION = "travel_knowledge_test"
$env:MONGODB_URI = "<test-database-uri>"
$env:EMBEDDING_PROVIDER = "gemini"
$env:EMBEDDING_MODEL = "gemini-embedding-001"
$env:EMBEDDING_DIMENSIONS = "768"
$env:GEMINI_API_KEY = "<embedding-secret>"
node scripts/ingestKnowledge.js knowledge/corpus.approved.json
Remove-Item Env:KNOWLEDGE_INGEST_ENABLED
```

Production deployment secrets, still placeholders:

```text
QDRANT_URL=https://<cluster-id>.<region>.cloud.qdrant.io
QDRANT_API_KEY=<qdrant-cloud-secret>
QDRANT_COLLECTION=travel_knowledge
EMBEDDING_PROVIDER=gemini
EMBEDDING_MODEL=gemini-embedding-001
EMBEDDING_DIMENSIONS=768
GEMINI_API_KEY=<embedding-secret>
KNOWLEDGE_INGEST_ENABLED=false
KNOWLEDGE_RETRIEVAL_ENABLED=false
KNOWLEDGE_PUBLISH_ENABLED=false
```

Set `KNOWLEDGE_INGEST_ENABLED` to the exact string `true` only for the approved production ingest, after that collection already exists. Unset it afterward. Any other ingest or retrieval flag value refuses the feature. The JSON result includes `publicationStatus: "unpublished"`. The script does not download pages.

## Provision the collection before ingest

PUT the collection on the target Qdrant cluster before running ingest. For `gemini-embedding-001`, with `EMBEDDING_DIMENSIONS` unset or set to `768`, use vector size `768` and distance `Cosine`:

```http
PUT /collections/<collection-name>
{"vectors":{"size":768,"distance":"Cosine"}}
```

Give each environment its own `QDRANT_URL` and collection name:

| Environment | `QDRANT_URL` | `QDRANT_COLLECTION` |
| --- | --- | --- |
| Local development | `http://127.0.0.1:6333` | `travel_knowledge_test` |
| Staging | The staging cluster URL | `travel_knowledge_staging` |
| Production | The production cluster URL | `travel_knowledge` |

An empty `QDRANT_COLLECTION` selects `travel_knowledge`. Startup, health checks, and guide retrieval do not create a collection.

## Feature flags

Each flag accepts only the exact string `true`. `false`, `TRUE`, `1`, and an unset variable leave the feature off.

| Flag | Requirement |
| --- | --- |
| `KNOWLEDGE_INGEST_ENABLED` | Exactly `true` for `scripts/ingestKnowledge.js` and `ingestGuide()`. Leave it unset or `false` on the running application. The script connects with `MONGODB_URI`, then `MONGO_URI`. Set `MONGODB_URI` on that process. |
| `KNOWLEDGE_PUBLISH_ENABLED` | Exactly `true` for `scripts/publishKnowledgeSource.js`. The script updates one verified MongoDB row and does not call Qdrant. It uses the same URI order as ingest. |
| `KNOWLEDGE_RETRIEVAL_ENABLED` | Exactly `true` before copilot or agent guide retrieval runs. Leave it unset or `false` until the published chunks have been checked. |
| `QDRANT_CREATE_COLLECTION` | Leave unset or `false`. Normal ingestion does not use it. |

## Roll back

1. Set `KNOWLEDGE_RETRIEVAL_ENABLED` to `false` and restart the API process. The running process keeps the environment it loaded at startup.
2. To stop one guide from being cited, set that MongoDB row's `publicationStatus` to `unpublished`. Retrieval then rejects it. The Qdrant points can remain. This repository has no unpublish script.
3. To remove a wrongly created collection, send a Qdrant DELETE for that collection name on the intended cluster after retrieval is off. This repository has no collection-delete command.

## Check points against MongoDB

After ingest, each `KnowledgeSource` row for those URLs should have:

- `verificationStatus` `verified`
- `publicationStatus` `unpublished`
- `contentHash` equal to the hash printed by the validator
- `sourceText` whose hash and `chunkGuide` chunks match the Qdrant payloads

Scroll the test collection:

```powershell
curl.exe -X POST http://127.0.0.1:6333/collections/travel_knowledge_test/points/scroll -H "Content-Type: application/json" -d "{\"filter\":{\"must\":[{\"key\":\"sourceUrl\",\"match\":{\"value\":\"<canonical-url>\"}}]},\"with_payload\":true,\"limit\":20}"
```

For every returned point, `payload.sourceUrl` and `payload.contentHash` must equal the MongoDB row, and `payload.text` must be one of the chunks of `sourceText`. A `verificationStatus` value on the point is not publication. Retrieval ignores it and reads the MongoDB row.

Retrieval returns a citation only when that MongoDB row is both `verified` and `published`. Before the publish command, a guide question must not cite these URLs.

## Publish one guide explicitly

```powershell
$env:KNOWLEDGE_PUBLISH_ENABLED = "true"
node scripts/publishKnowledgeSource.js "<canonical-url>"
Remove-Item Env:KNOWLEDGE_PUBLISH_ENABLED
```

The command refuses a missing row and a row that is not `verified`. It does not embed and it does not call Qdrant.

Turn on retrieval only in the test shell after that check:

```powershell
$env:KNOWLEDGE_RETRIEVAL_ENABLED = "true"
```

Unset it when the check is finished. Do not leave either flag set in the application environment.
