# Winter Rubric v2

This branch starts at [`cfc4ca9`](https://github.com/AtharvDhiman/rubric-protocol/commit/cfc4ca9d6f8a6ce045218a0f4ca017fe9c46a9ea). See the [existing CSV workflow and Devnet rehearsal](winter-evidence.md) for version 1.

## Seal and inspect evidence

1. Open **Create** and expand **Check an evidence file**. Use the rule examples or write your own. Only use evidence you can share publicly. File names are exact, case-sensitive names from the evidence packet.
2. Check the canonical clauses and their SHA-256 in the confirmation dialog. Sign and fund the rubric on Solana Devnet with test tokens. Configure an independent reviewer wallet before creating the task.
3. Submit the referenced files and sign their hash with the worker wallet. Evidence packets still allow four files and 12,000 total decoded bytes. Public notes are optional.
4. Run the evidence check. Review the measured or extracted findings. An allowlisted wallet other than the poster or worker signs the final rationale and clause rulings. A deterministic pass or fail cannot be changed. A manual finding leaves its clause for the reviewer to assess and cite.

```text
[evidence:v1] CSV results.csv rows>=2 columns=id,status
[evidence:v1] SHA256 results.csv <64 lowercase hexadecimal characters>
[evidence:v2] PDF report.pdf contains "Acceptance summary"
[evidence:v2] GITHUB LICENSE AtharvDhiman/rubric-protocol cfc4ca9d6f8a6ce045218a0f4ca017fe9c46a9ea LICENSE
```

- **PDF.** The verifier searches the case-sensitive, whitespace-normalized PDF text layer, one page at a time. It records a page and an excerpt for matches, plus an example extracted page if the phrase is absent. Unreadable or password-protected PDFs, blank or scanned pages with no match, and PDFs over 20 pages go to manual review. A bounded server worker reads the uploaded bytes with PDF.js. It performs text extraction without rendering pages or following document links.
- **GitHub.** This checks the submitted file against the bytes served at the sealed public repository, full lowercase commit ID and exact path. The fetch uses `raw.githubusercontent.com` without credentials, refuses redirects, times out after four seconds and reads at most 12,000 decoded bytes. A failed retrieval goes to manual review. A byte mismatch fails the clause. The finding links to the commit and path and records the fetched SHA-256 and retrieval time. GitHub restricts Git-object-shaped ref names, so the 40-character pin cannot be a branch name. [GitHub ref-name rules](https://docs.github.com/en/get-started/using-git/dealing-with-special-characters-in-branch-and-tag-names#restrictions-on-names-in-github)
- **Receipts.** A task with an evidence-v2 clause uses a receipt with the on-chain rubric and submission hashes, clause indexes, uploaded digests, expected and observed values, and citations. The initial receipt is frozen when the task goes to Held. The review wallet signs the receipt hash as part of its decision. The terminal verdict also publishes the review wallet's proof, and `hashVerdictHex(verdict)` is the reasoning hash pinned to the on-chain decision. Tasks that use only evidence-v1 clauses keep their original receipt format.

## Draft from a brief

On **Create**, expand **Draft clauses with Gemini** and request an editable draft with an authorized wallet. Gemini gets the brief. The server validates the structured output, rule types, exact syntax, size limits, and presence of a human-review criterion. Use the suggestion to populate the form, then edit it before the normal seal confirmation. Manual editing is available without a provider.

For a confirmed Gemini free-tier project, set `RUBRIC_EVIDENCE_AI=1`, `GEMINI_API_KEY`, and optionally `GEMINI_MODEL`. Set `RUBRIC_DRAFTER_ADDRESSES` to the comma-separated wallet addresses allowed to draft from the browser. The browser endpoint accepts a fresh wallet proof over the precise brief and enforces a 30-second cooldown and replay check in each app process. Distributed deployments should account for the provider quota across their instances. The CLI shares the validator and works with the same provider configuration and no browser allowlist.

```sh
cd web
npx tsx scripts/draft-evidence-rubric.mts /path/to/brief.txt
```

## Compatibility and verification

This slice requires no Prisma migration or program upgrade. Use Node 22.13 or newer for PDF.js. Set `RUBRIC_EVIDENCE_AI=0` to disable Gemini while retaining the manual workflow. Roll back the app before offering v2 tasks to workers, or retain the v2 reviewer until already sealed v2 tasks settle or reach the existing reclaim window.

```sh
cd web
npm test
npm run typecheck
npm run lint -- --ignore-pattern '.claude/worktrees/**'
npm run build
```

The HTTP test fixtures replace model responses and GitHub network responses. The PDF fixtures are generated PDFs and exercise the actual extraction worker. The review tests use real wallet signatures against simulated database and on-chain state. The browser and network rehearsal results are recorded separately from these tests.
