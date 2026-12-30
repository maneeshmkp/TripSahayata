/**
 * Validate a local guide file. Does not ingest, embed, or connect to Qdrant or MongoDB.
 * Usage: node scripts/validateKnowledgeCorpus.js knowledge/corpus.template.json
 */
import fs from "fs"
import { validateCorpusDocument } from "../services/knowledge/corpusValidation.js"

const file = process.argv[2]
if (!file) {
  console.error("Pass the corpus JSON file. This script does not ingest it.")
  process.exit(1)
}

const parsed = JSON.parse(fs.readFileSync(file, "utf8"))
const result = validateCorpusDocument(parsed)
console.log(JSON.stringify(result, null, 2))
process.exit(result.ok ? 0 : 1)
