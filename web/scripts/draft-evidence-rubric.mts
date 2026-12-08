import { readFileSync } from "node:fs";
import { draftEvidenceRubric } from "../lib/evidence-draft";

const briefPath = process.argv[2];
if (!briefPath) throw new Error("Pass a file containing the work brief.");
const { title, clauses } = await draftEvidenceRubric(readFileSync(briefPath, "utf8"));
console.log(JSON.stringify({ title, clauses }, null, 2));
