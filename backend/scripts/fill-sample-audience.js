// Fills sample audience profile + First Cost (Quote) on an existing local database, where empty.
// Usage (inside backend/): node scripts/fill-sample-audience.js [path/to/brand_workspace.db]
import { DatabaseSync } from "node:sqlite";
import { fillSampleAudience } from "../src/db/sampleAudience.js";

const path = process.argv[2] ?? new URL("../data/brand_workspace.db", import.meta.url).pathname;
const db = new DatabaseSync(path);
console.log(`Filled sample audience and quote data on ${fillSampleAudience(db)} campaigns in ${path}`);
db.close();
