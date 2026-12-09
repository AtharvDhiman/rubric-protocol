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
[evidence:v2] PNG preview.png width=1280 height=720
[evidence:v2] GITHUB LICENSE AtharvDhiman/rubric-protocol cfc4ca9d6f8a6ce045218a0f4ca017fe9c46a9ea LICENSE
[evidence:v2] WEB website.txt https://www.iana.org/help/example-domains title "Example Domains"
```

- **PDF.** The verifier searches the case-sensitive, whitespace-normalized PDF text layer, one page at a time. It records a page and an excerpt for matches, plus an example extracted page if the phrase is absent. Unreadable or password-protected PDFs, blank or scanned pages with no match, and PDFs over 20 pages go to manual review. A bounded server worker reads the uploaded bytes with PDF.js. It performs text extraction without rendering pages or following document links.
- **PNG.** The verifier measures the exact encoded width and height, checks the chunk framing and CRCs, and records the uploaded byte digest. An unreadable container goes to manual review. The check covers the PNG header dimensions. Pixel content and visual acceptance criteria require human review. [W3C PNG specification](https://www.w3.org/TR/png-3/)
- **GitHub.** This checks the submitted file against the bytes served at the sealed public repository, full lowercase commit ID and exact path. The fetch uses `raw.githubusercontent.com` without credentials, refuses redirects, times out after four seconds and reads at most 12,000 decoded bytes. A failed retrieval goes to manual review. A byte mismatch fails the clause. The finding links to the commit and path and records the fetched SHA-256 and retrieval time. GitHub restricts Git-object-shaped ref names, so the 40-character pin cannot be a branch name. [GitHub ref-name rules](https://docs.github.com/en/get-started/using-git/dealing-with-special-characters-in-branch-and-tag-names#restrictions-on-names-in-github)
- **Receipts.** A task with an evidence-v2 clause uses a receipt with the on-chain rubric and submission hashes, clause indexes, uploaded digests, expected and observed values, and citations. The initial receipt is frozen when the task goes to Held. The review wallet signs the receipt hash as part of its decision. The terminal verdict also publishes the review wallet's proof, and `hashVerdictHex(verdict)` is the reasoning hash pinned to the on-chain decision. Tasks that use only evidence-v1 clauses keep their original receipt format.
- **Website.** Upload a plain text file containing the exact sealed public HTTPS URL. The server measures the case-sensitive, whitespace-normalized HTML head title and records the retrieved URL, timestamp, and response digest. A mismatched reference fails without a request. The server accepts public IPv4 DNS answers only and pins the connection to the checked address with TLS hostname verification. Requests carry no credentials and stop on redirects, non-HTML or compressed content, more than 65,536 bytes, or four seconds including DNS. Unavailable sources go to manual review. [IANA address registry](https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml)

## Draft from a brief

On **Create**, expand **Draft clauses with Gemini** and request an editable draft with an authorized wallet. Gemini gets the brief. The server validates the structured output, rule types, exact syntax, size limits, and presence of a human-review criterion. Use the suggestion to populate the form, then edit it before the normal seal confirmation. Manual editing is available without a provider.

For a confirmed Gemini free-tier project, set `RUBRIC_EVIDENCE_AI=1`, `GEMINI_API_KEY`, and optionally `GEMINI_MODEL`. Set `RUBRIC_DRAFTER_ADDRESSES` to the comma-separated wallet addresses allowed to draft from the browser. The browser endpoint accepts a fresh wallet proof over the precise brief and enforces a 30-second cooldown and replay check in each app process. Distributed deployments should account for the provider quota across their instances. The CLI shares the validator and works with the same provider configuration and no browser allowlist.

```sh
cd web
npx tsx scripts/draft-evidence-rubric.mts /path/to/brief.txt
```

The free-tier run with `gemini-3.5-flash-lite` returned a schema-valid CSV and human-review draft. An earlier result failed exact evidence-syntax validation. The next result passed after the prompt clarified which entries require the literal rule. Calls to `gemini-3.1-flash-lite` returned HTTP 503, and a `gemini-3.5-flash-lite` call returned HTTP 504. [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)

## AI Court

For an evidence-v2 task, local collection labels bounded excerpts from public notes and the deterministic receipt. The assessor and blind checker receive the same collection independently and can comment on human-review clauses. Each result must reference an available source. A missing source, a malformed response, a provider failure, different outcomes, or a lack of overlapping citations leaves the clause for the reviewer. The two role results and latencies appear on the task and versioned evidence API, outside the deterministic evidence receipt. The reviewer still signs the decision, and typed checks retain their original authority.

With `RUBRIC_EVIDENCE_AI=1`, both calls use `GEMINI_MODEL` by default. Use `GEMINI_COURT_CHECKER_MODEL` for a separate confirmed free-tier model. The record indicates when both roles share a model. The pending human hold is written before any model calls. A human can settle the hold while the providers respond. Only an advisory record available at review time is included in the final on-chain verdict hash.

Run `npx tsx scripts/benchmark-evidence-court.mts` with a confirmed free-tier key. The four synthetic cases cover a reproducible command, direct contradiction, missing artifact evidence, and instructions embedded in untrusted notes. Each case has one pre-labeled judgment. The benchmark counts valid responses, label matches, paired agreement, and elapsed wall time per role.

| Live run | Assessor | Checker | Paired agreement |
| --- | --- | --- | --- |
| Two models | 0 valid of 4. All four Gemini 3.1 Flash-Lite calls returned HTTP 503. | 3 valid of 4 and all three matched. One Gemini 3.5 Flash-Lite response failed validation. | No comparable pairs |
| Shared Gemini 3.5 Flash-Lite model | 3 valid of 4 and all three matched | 1 valid of 4 and matched | 1 of 1 comparable pairs |

The observed wall times ranged from 1,270 to 17,823 ms, including provider errors. Four synthetic cases measure behavior in this rehearsal. [Two-model benchmark](winter-rubric-v2/court-benchmark.json) · [Shared-model benchmark](winter-rubric-v2/court-benchmark-shared-model.json)

## Link two milestones

Use the milestone-enabled program on a dedicated test deployment. Build its IDL and set `RUBRIC_IDL_FILE` to that absolute path, `NEXT_PUBLIC_PROGRAM_ID` to its address, and `NEXT_PUBLIC_RUBRIC_MILESTONES=1`. Create and fund two open tasks from the same poster wallet. In **Milestone escrow**, enter the two record IDs from their task URLs, check the exact criteria, amounts and deadlines, and sign. The program verifies both funded token accounts and seals the plan and both membership records in one transaction. Membership is permanent and a task can be linked to only one plan.

The initial version supports two milestones per plan. Funding occurs when the individual tasks are created. Sealing the plan groups those funded escrows without moving tokens. Each task retains its own payout, fee, deadline and reclaim rules. The plan's current task states come from the chain. `GET /api/v1/milestone-plans/<plan-address>` serves the same plan as JSON, including the cluster, immutable terms in base units, and available links to the individual records.

See [signed disputes and revisions](winter-disputes.md) for participant eligibility, the settlement pause, migration, and the local signed payout and refund proof.

See [monitoring and integrations](winter-integrations.md) for wallet status updates, duplicate artifact flags, the settlement health endpoint, signed webhook delivery, and the scoped rehearsal wallets.

## Compatibility and verification

The evidence changes require no program upgrade. The milestone instruction adds two account types and preserves the existing Task, Config and Limits layouts. Neither workflow requires a Prisma migration. Keep the public deployment separate. Use Node 22.13 or newer for PDF.js. Set `RUBRIC_EVIDENCE_AI=0` to turn off Gemini. Use `NEXT_PUBLIC_RUBRIC_MILESTONES=0` to hide milestone creation. Keep the v2 reviewer available for already sealed v2 tasks until they settle or reach the reclaim window.

```sh
cd web
npm test
npm run typecheck
npm run lint -- --ignore-pattern '.claude/worktrees/**'
npm run build
```

If a Windows install fails in a transitive wallet SDK's install script, run `npm ci --ignore-scripts` followed by `npm run db:generate` from `web/`. The baseline browser rehearsal used this setup.

The baseline web run passed 936 tests. The completed upgrade run passed 1,002 with the seven opt-in judge tests skipped. Type checking, production build and lint passed with the commands above. Unscoped lint also discovers an unrelated nested Claude worktree in this checkout. The suite simulates Gemini and source retrieval, runs real parsers on fixtures, and uses real wallet signatures with simulated database and chain state. Live Gemini checks and actual Devnet settlements ran separately.

The Anchor suite ran against a fresh Agave 4.3.2 validator with disposable wallets and SPL test tokens. The final `sBPFv3` default build passed 52 tests and skipped three cases reserved for `short-grace`. The `short-grace` build passed all 55. The new cases verify exact fee rounding, one winning transaction among concurrent settlement requests, concurrent attempts to reuse a milestone, rollback of a rejected plan, recovery of an expired second milestone, and expiry of an unresolved dispute.

```sh
# Run against a disposable validator with the test program deployed upgradeable.
ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 ANCHOR_WALLET=/path/to/disposable-admin.json \
  npx ts-mocha -p tsconfig.json -t 1000000 tests/rubric.ts
```

## App rehearsal and screenshots

Use the wallet and mint setup from the [original rehearsal](winter-evidence.md#verify-the-upgrade). For a local validator, launch the app in development mode with `NEXT_PUBLIC_SOLANA_CLUSTER=localnet`, a loopback `NEXT_PUBLIC_RPC_URL`, and `RUBRIC_EVIDENCE_LOCAL_GENESIS` equal to the validator's actual genesis hash. That override is accepted only in development against a loopback RPC with the pinned genesis. Set `EVIDENCE_IDL` to the isolated IDL and run from `web/`:

```sh
npx tsx scripts/evidence-devnet.mjs --local-validator --v2 --milestones --initialize
```

Omit `--initialize` once the isolated config and limits exist. Add `--prepare-only` to create two funded records for the browser workflow. Add `--png` to measure matching 1 × 1 and mismatching 2 × 1 PNG fixtures in the same settlement flow. For a separately funded Devnet rehearsal, omit `--local-validator` and use the actual Devnet genesis and dedicated deployment.

The successful app rehearsal used a disposable local validator, a fresh PostgreSQL database, a generated PDF and CSV, and a live read of the pinned public GitHub file. The reviewer used a real disposable wallet signature. Gemini was disabled. Each step used the normal task API and signed Solana transactions.

| Milestone | Findings | Final movement |
| --- | --- | --- |
| Matching evidence | Two CSV rows, matching digest, PDF phrase on page 2, exact GitHub file bytes | 980,000 test base units to the worker and a 20,000-unit fee. [Signed payout receipt](winter-rubric-v2/payout-receipt.json) |
| Changed evidence | Missing CSV row and header, digest mismatch, phrase absent, changed GitHub bytes | 1,000,000 test base units returned to the poster with zero fee. [Signed refund receipt](winter-rubric-v2/refund-receipt.json) |

The test checked both escrow closures, the second escrow staying funded after the first payment, a rejected action signature, a stale evidence hash, a contradictory deterministic ruling, terminal replay, and both on-chain reasoning hashes. [Milestone receipt JSON](winter-rubric-v2/milestone-plan.json)

The second local-validator rehearsal included the PNG clause. It recorded a 1 × 1 match and a 2 × 1 mismatch, then checked the signed payout and refund against the on-chain reasoning hashes. [PNG measurements and transaction receipts](winter-rubric-v2/png-rehearsal.json)

The website rehearsal used `--v2 --web`. Both local settlements recorded the live IANA page title and HTML digest. The failing task was refunded because of its CSV, PDF, and GitHub findings. The website tests independently cover title and URL mismatches, private DNS answers, redirects, oversized content, and retrieval failures. [Website source and local settlement proof](winter-rubric-v2/website-rehearsal.json)

The browser checks covered keyboard activation of the Create actions, the PDF and GitHub citation on a 390px screen, and the refund explanation without horizontal overflow. [Baseline Create at `cfc4ca9`](winter-rubric-v2/create-baseline.jpg) · [Create with v2 rules](winter-rubric-v2/create-v2.jpg) · [Mobile evidence receipt](winter-rubric-v2/mobile-evidence-receipt.jpg) · [Milestone outcomes](winter-rubric-v2/milestone-outcomes.jpg)

The desktop browser also exercised duplicate task rejection, displayed both exact milestone terms, and signed a plan using the repository's Phantom test adapter and a disposable wallet. The validator confirmed the resulting transaction. This exercise exposed a missing browser Buffer method in the shared task PDA encoding. Using `DataView` keeps the little-endian seed identical across browser and Node. [Browser-signed plan](winter-rubric-v2/browser-plan.json)

The first end-to-end run held a valid PDF because bundling changed how PDF.js found its worker module. The fix loads the traced worker from disk with Node. The repeat run recovered the expected page 2 text and verified both settlement paths. The production trace includes the worker and the PDF.js module. The Next.js server measured 697 ms and 818 ms for the two warm verification requests, including local extraction, the live GitHub read, and the database write. These two timings measure the evidence path with Gemini disabled.

## Public Devnet rehearsal

The new sBPFv3 program was deployed separately from the historical deployment with disposable wallets and a new test mint. The public RPC faucet returned HTTP 410. The entrant funded the disposable Devnet payer through the web faucet. The first upload hit RPC rate limits. A paced upload resumed the same buffer and confirmed each byte before deployment. The on-chain program data matched the 468,472-byte local binary byte-for-byte. [Dedicated v2 program](https://explorer.solana.com/address/5gXSaQCt3YGRoqWwZYRYRVyU6H8ha83GAsEpWhQRaagq?cluster=devnet) · [Confirmed deployment](https://explorer.solana.com/tx/5U2sG2YQdM2DoBLVuiZCpN2HpGzxdW32HeeMeD4VtSCPXhnSGQXFjMAfwDRjxNmts8GoEGRLwV1pMEwWYbqMjng7?cluster=devnet)

Run the isolated app with the dedicated program's IDL and confirmed Devnet genesis, then run `npx tsx scripts/evidence-devnet.mjs --initialize --v2 --milestones --disputes --agent-scope`. The poster's signed approval locked two one-million-base-unit tasks under a cumulative two-million-unit cap. The worker signed both submissions and a revision for the first task. The reviewer signed both separate rulings. The rehearsal confirmed both escrow closures, the sibling balance after payout, original and revised submission hashes, and idempotent settlement. The receipt client independently verified both reviewer signatures against the reasoning hashes checked on-chain. [Signed plan](https://explorer.solana.com/tx/5QkHd7vE4GicFW99ArHL2Hmk9C5uauAepjHfhA1v2MV6CHPS2AGutHmrQmBRjAhN5NC1nHgizAq51Syxy1Z2CugU?cluster=devnet) · [Devnet receipts and approval](winter-rubric-v2/devnet-v2-rehearsal.json)

| Confirmed outcome | Slot | Test token movement |
| --- | --- | --- |
| [Revised milestone payout](https://explorer.solana.com/tx/2PEp5rxfkB5TzdUyFoJ8W1D7wi9iHDkAfPtYdYWi4JSmLAyrNnnrnw23nY86a4J8do9LyekB43kWpQotWq8pYBux?cluster=devnet) | 530888666 | 980,000 base units to the worker and 20,000 fee |
| [Disputed milestone refund](https://explorer.solana.com/tx/5vwkxxJqEsQcS9253QfzrXSGC8Rv151WbxzzbPsUng62rM4MyiQByRq7zhqgD83h6txjf74t6CvsdtJPfi2JKgDQ?cluster=devnet) | 530888744 | 1,000,000 base units to the poster and zero fee |

The desktop browser showed the plan's paid and refunded milestones. The 390px mobile view showed the signed dispute decision and revision without horizontal overflow. The app's settlement-health check returned HTTP 200 with two matching records and no mismatches or unreadable accounts. [Devnet milestones](winter-rubric-v2/devnet-milestones.jpg) · [Mobile Devnet dispute](winter-rubric-v2/devnet-mobile-dispute.jpg)

Separate runs with `--v2 --web` and `--v2 --png` each paid on passing work and refunded on failing work. The website run recorded the live IANA title for both receipts. The PNG run recorded a measured 1 × 1 match and a 2 × 1 mismatch. The labeled Devnet `/stats` endpoint reported all six tasks under the team-controlled test wallets, three payouts and three ruled refunds, and zero external activity. [Website and PNG Devnet evidence](winter-rubric-v2/devnet-evidence.json) · [On-chain test stats](winter-rubric-v2/devnet-stats.json)

The original Devnet payout and refund are also still independently readable. [Historical Devnet payout](https://explorer.solana.com/tx/4gozS5W2HJSSGnjePWtdv49DAQgyAUr415KFz8JtTLkucfZjc86yJarDaAFbTtP6zER39fH2HT6L1J2R84txmzxV?cluster=devnet) · [Historical Devnet refund](https://explorer.solana.com/tx/56nTcXY8wbMgJjEcBVH9QA2oCHpokYcJ5LSxTpqdwqtcQmCqFWEjRf5B2TZdnVmAciJX9BjhNXAz3iGZwirjjjPG?cluster=devnet)

## Evidence API and receipt client

`GET /api/v1/tasks/<record-id>/evidence` returns the indexed review status, sealed rubric and submission digests, clause findings, and the signed verdict when the task was ruled. Pending evidence and expiry refunds may have no terminal reasoning receipt. The endpoint serves the public record and leaves attachments on the existing task API. The milestone route exposes its independent on-chain reads.

From `web/`, run `npx tsx scripts/read-evidence-receipt.mts <app-url> <record-id> [on-chain-reasoning-hash]`. The client reuses the canonical hash implementation and verifies the v2 reviewer signature and claim binding. Supply a hash read independently from the task account to verify the chain commitment. The CLI returned `valid` for both local rehearsal receipts with the independently checked hashes. The exact version 1 format remains verifiable against the published reasoning hash.

## Verified work and certificates

Open `/portfolio/<worker-wallet>` or follow **Worker’s verified portfolio** on a completed evidence task. The portfolio lists approved evidence payouts only. The app checks the program account, chain state, worker, mint, amount, committed hashes, confirmed settlement instruction, and signed evidence receipt before serving each item. Historical records require an RPC endpoint that retains their transactions.

`GET /api/v1/tasks/<record-id>/certificate?download=1` exports JSON containing the exact receipt, task address, program and network genesis, worker, bounty, and confirmed settlement signature. The existing receipt client verifies its embedded record, and `verifyWorkCertificate` also checks the network, worker, payment details and transaction against independently obtained chain data. The mobile check downloaded a revised-work certificate by keyboard and confirmed the refund endpoint returned 404. [Local work certificate](winter-rubric-v2/work-certificate.json) · [Mobile portfolio](winter-rubric-v2/portfolio-mobile.jpg)

The 390px Devnet portfolio showed the revised milestone and downloaded its certificate via keyboard. Verification matched the original submission, revised evidence, signed reasoning hash, and settlement transaction against the Devnet rehearsal proof. The refunded sibling milestone returned HTTP 404 at the certificate endpoint. [Public Devnet work certificate](winter-rubric-v2/devnet-work-certificate.json)

## Remaining checklist

| Checklist | Remaining work |
| --- | --- |
| 1, 3 | CSV covers rows, headers and exact bytes. Typed value checks need a real acceptance criterion. The image check currently covers PNG dimensions and SHA-256. Other image formats and OCR need a specific use case. |
| 25 | The four labeled cases measured free-tier latency, availability, and agreement. A larger representative corpus and repeated measurements would be required to estimate accuracy. |
| 16–18 | My work updates while open, the health endpoint samples recent tasks, and the dispute flow can recover its confirmation. Full-history reconciliation and cross-task duplicate detection remain outside these checks. |
| 21–22 | The rehearsal signer applies a wallet-signed fixed task scope and budget. A hosted delegation service for unrelated agents remains pending. |
| 30 | The browser exercised desktop and mobile receipt layouts, keyboard refresh and certificate download, and plan creation with a disposable wallet. Submission, dispute, and review wallet signatures are proven by the API rehearsal. Full browser signing coverage for these actions remains pending. |
| 35–36 | The 1:42 English OpenMotion export has 24 captions synced to the narration. [Video outline](winter-race-update-outline.md), [subtitles](winter-race-update.en.srt), [public post draft](winter-race-public-post.md), and [Earn checklist and draft](winter-race-earn-entry.md) are ready. Participation needs entrant confirmation. Registration, publication, and submission remain pending. |
