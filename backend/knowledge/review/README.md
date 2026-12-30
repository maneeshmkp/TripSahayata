# Review-only knowledge drafts

These files are not an approved corpus. Do not pass them to `scripts/ingestKnowledge.js` or `scripts/publishKnowledgeSource.js`. Do not set `KNOWLEDGE_INGEST_ENABLED`, `KNOWLEDGE_RETRIEVAL_ENABLED`, or `KNOWLEDGE_PUBLISH_ENABLED` for them.

`corpus.approved.json` has not been created. Every draft keeps `verificationStatus` as `pending`. Nothing here is published.

## Documents

- `agra-heritage-escape.draft.json` — seed itinerary "Agra Heritage Escape - 2 Days". Proposed duration is 2 days. The MongoDB itinerary titled "Agra" is excluded. Hotel names and clock times are in the indexable text. Budget, hotel rating, coordinates, best-time text, and unchecked descriptive claims are not. Day 2 stays in stored order: 5:00 PM, then 3:00 PM.
- `jammu-kashmir-vaishno-devi.draft.json` — the user's firsthand account is the proposed narrative. There is one Vaishno Devi visit. Sonamarg, a Dal Lake houseboat day, Pahalgam with Mini Switzerland Valley, and Gulmarg are included only as the user reported them. The five-day MongoDB itinerary is comparison only. Trip length is not set. The 3–4 AM Srinagar departure date is unresolved.
- `kashmir-valley-journey.draft.json` — superseded pointer. The 4-day seed itinerary is not the current proposal.

Goa Budget Escape, the Goa sample blog, and fallback-generated Goa activities are excluded. They are not knowledge documents.

## Retrieval destination

Guide retrieval compares `destination` with an exact trimmed match.

- Agra: `Agra, India`
- Jammu & Kashmir: `Jammu, Katra, Srinagar, Kashmir, India`

## Source id and permission

`first-party-source-proposal.md` proposes a `sourceKey` field without changing `http` URL validation or URL citations.

`permission-note.template.md` is the note that still needs your confirmation. These drafts do not grant it.

Seed data, live itinerary records, and application code were not modified for this review.
