import * as z from "zod/v4";
import type { ExtendedClauseEvidence } from "./evidence";
import { normalizeText } from "./hash";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.strictObject({
  id: z.string(), origin: z.enum(["worker notes", "measured", "extracted"]), location: z.string(),
  text: z.string(), sha256: digest.optional(),
});
const finding = z.strictObject({
  index: z.number().int().nonnegative(),
  result: z.enum(["supports", "contradicts", "insufficient"]),
  citations: z.array(z.string().min(1)).max(8),
  rationale: z.string().trim().min(1).max(300),
});
export const courtResponse = z.strictObject({ findings: z.array(finding).max(12) });
const roleRecord = z.strictObject({
  model: z.string().min(1).max(120), status: z.enum(["observed", "missing", "unavailable", "invalid"]),
  elapsedMs: z.number().int().nonnegative(), providerStatus: z.number().int().min(400).max(599).optional(),
  findings: courtResponse.shape.findings,
});
export const courtRecord = z.strictObject({
  version: z.literal(1), rubricHash: digest, submissionHash: digest, sameModel: z.boolean(),
  collection: z.strictObject({ method: z.literal("Rubric evidence extracts v1"), sources: z.array(source) }),
  assessor: roleRecord, checker: roleRecord,
  clauses: z.array(z.strictObject({ index: finding.shape.index, status: z.enum(["agreed", "disagreement", "missing", "unavailable"]) })),
});
export type CourtRecord = z.infer<typeof courtRecord>;

export function boundEvidenceCourt(report: unknown, evidence: { rubricHash?: string; submissionHash: string } | null | undefined) {
  if (!evidence?.rubricHash || !report || typeof report !== "object" || !("court" in report)) return undefined;
  const parsed = courtRecord.safeParse(report.court);
  if (parsed.success && parsed.data.rubricHash === evidence.rubricHash && parsed.data.submissionHash === evidence.submissionHash) return parsed.data;
  return undefined;
}

type Inputs = {
  rubricHash: string; submissionHash: string; clauses: string[]; notes: string; observations: ExtendedClauseEvidence[];
};
type Role = "assessor" | "checker";
export type CourtPrompt = { clauses: { index: number; criterion: string }[]; sources: z.infer<typeof source>[] };
export type CourtModels = { [role in Role]: { model: string; run: (prompt: CourtPrompt) => Promise<unknown> } };

function collect(notes: string, observations: ExtendedClauseEvidence[]): CourtPrompt["sources"] {
  const lines = notes.split("\n").flatMap((line, index) => {
    const text = normalizeText(line);
    return text ? [{ id: `note-${index + 1}`, origin: "worker notes" as const, location: `Public notes, line ${index + 1}`, text: text.slice(0, 300) }] : [];
  }).slice(0, 12);
  const observed = observations.flatMap((observation) => {
    if (observation.passed === null || !observation.file || !observation.sha256 || !observation.observed) return [];
    const location = observation.page ? `${observation.file}, page ${observation.page}` : observation.source?.url ?? observation.file;
    return [{ id: `clause-${observation.index + 1}`, origin: observation.method, location, text: observation.observed.slice(0, 300), sha256: observation.sha256 }];
  });
  return [...lines, ...observed];
}

async function runRole(role: CourtModels[Role], prompt: CourtPrompt): Promise<z.infer<typeof roleRecord>> {
  const started = performance.now();
  const unavailable = (status: "missing" | "unavailable" | "invalid") => ({ model: role.model, status, elapsedMs: Math.round(performance.now() - started), findings: [] });
  if (!prompt.sources.length) return unavailable("missing");
  let raw: unknown;
  try {
    raw = await role.run(prompt);
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
    const providerStatus = typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined;
    return { ...unavailable("unavailable"), ...(providerStatus ? { providerStatus } : {}) };
  }
  const parsed = courtResponse.safeParse(raw);
  const validIds = new Set(prompt.sources.map(({ id }) => id));
  const response = parsed.success ? parsed.data.findings : [];
  if (response.length !== prompt.clauses.length || new Set(response.map(({ index }) => index)).size !== response.length ||
      !response.every(({ index, result, citations }) => prompt.clauses.some((clause) => clause.index === index) &&
      (result === "insufficient" || citations.length > 0) && citations.every((id) => validIds.has(id)))) return unavailable("invalid");
  return { model: role.model, status: "observed", elapsedMs: Math.round(performance.now() - started), findings: response };
}

export async function runEvidenceCourt(input: Inputs, models: CourtModels): Promise<CourtRecord | null> {
  const clauses = input.clauses.map(normalizeText).filter(Boolean).flatMap((criterion, index) =>
    criterion.toLowerCase().startsWith("[evidence:") ? [] : [{ index, criterion }]);
  if (!clauses.length) return null;
  const sources = collect(input.notes, input.observations);
  const prompt = { clauses, sources };
  const [assessor, checker] = await Promise.all([runRole(models.assessor, prompt), runRole(models.checker, prompt)]);
  return {
    version: 1, rubricHash: input.rubricHash, submissionHash: input.submissionHash, sameModel: assessor.model === checker.model,
    collection: { method: "Rubric evidence extracts v1", sources }, assessor, checker,
    clauses: clauses.map(({ index }) => {
      if (!sources.length) return { index, status: "missing" };
      const left = assessor.findings.find((item) => item.index === index);
      const right = checker.findings.find((item) => item.index === index);
      if (!left || !right) return { index, status: "unavailable" };
      if (left.result === "insufficient" || right.result === "insufficient") return { index, status: "missing" };
      if (left.result !== right.result || !left.citations.some((id) => right.citations.includes(id))) return { index, status: "disagreement" };
      return { index, status: "agreed" };
    }),
  };
}
