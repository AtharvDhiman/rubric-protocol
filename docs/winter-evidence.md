# Winter Challenge evidence workflow

## What changed from `dbe6d18`

Rubric already sealed text clauses and work hashes on Solana, used a model to judge submissions, and let an allowlisted wallet sign a human ruling for a held task. The new evidence path adds file bytes to the worker's submission, deterministic findings for individual sealed clauses, and a mandatory review before settlement. Evidence tasks use the existing Solana program, task accounts and Postgres tables.

## Create, submit and review

1. Point the app at a dedicated Solana Devnet program with a funded verifier and a test SPL mint. Configure `REVIEWER_ADDRESSES` with an independent wallet. The app checks the RPC's Devnet genesis as well as the configured cluster.
2. In **Create**, expand **Check an evidence file** and add the CSV example. Edit the filename, minimum row count and comma-separated header names. Add prose criteria for work a person must assess.
3. The poster signs and funds the sealed rubric. The worker selects one to four files totaling up to 12,000 bytes and can add 2,000 characters of public notes. File names, notes and original file bytes form a canonical JSON packet. The worker signs and commits the existing submission hash on-chain. A staged packet can be retried unchanged by the same wallet.
4. The app re-reads the sealed rubric, worker, mint and submission. It shows a finding for each artifact clause and moves the task to **Held**. The confirmation API checks that each supplied signature actually invoked the requested Rubric action on that task.
5. An allowlisted reviewer who is neither the poster nor the worker views the files and findings, rules on any prose clauses, adds a public summary and signs with their wallet. The server recomputes the file findings before authorizing settlement. It refuses a signed ruling that contradicts a deterministic result. All clauses must pass for a payout. Otherwise, the contract returns the full bounty to the poster. The published verdict includes the findings and the submission hash. Its SHA-256 is the on-chain reasoning hash.

### Rule syntax

```text
[evidence:v1] CSV results.csv rows>=2 columns=id,status
[evidence:v1] SHA256 results.csv <64 lowercase hex digits>
```

CSV checks decode UTF-8, measure data rows excluding the header and compare headers case-sensitively. Quoted fields can contain commas, escaped quotes and line breaks. Duplicate headers, inconsistent row widths and entirely blank data rows fail. A SHA-256 rule compares exact file bytes and can pin a file of any type. An exact digest proves a byte match. CSV measurements establish structure and counts. The reviewer still assesses provenance and meaning.

Uploads are public, including the original bytes. Reviewers download an inert attachment and choose a trusted viewer. The verifier never executes files or fetches arbitrary URLs. The single-verifier trust model, pre-existing reclaim window and requirement for someone independent to review remain part of this workflow. Use an agreed worker for the Devnet rehearsal. The existing task model provides one staging slot, so the first valid staged packet reserves that slot.

### Optional Gemini assistance

Use only a Gemini **free-tier** project. Set `RUBRIC_EVIDENCE_AI=1` and `GEMINI_API_KEY`, with `GEMINI_MODEL` optional. From `web/`, draft an editable rubric with:

```sh
npx tsx scripts/draft-evidence-rubric.mts /path/to/brief.txt
```

The draft outputs a typed CSV rule and measurable human criteria. Check the suggested thresholds and paste the approved clauses into **Create** before signing. The deployed feature can also ask Gemini to comment on prose clauses using the worker's public notes. It sends no file bytes to the model. The hold and deterministic findings are saved first, so provider downtime leaves the signed review route available. Model suggestions cannot authorize settlement.

## Verify the upgrade

From `web/`, run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`.

For an isolated Devnet run, configure a local database and app with the test program's IDL, program ID, mint, verifier and reviewer. Start the app on `127.0.0.1`. Export `EVIDENCE_APP` for its local URL and set `EVIDENCE_IDL` to the matching IDL if using a separate file. Set `EVIDENCE_POSTER_FILE`, `EVIDENCE_WORKER_FILE`, `EVIDENCE_VERIFIER_FILE` and `EVIDENCE_REVIEWER_FILE` to disposable keypair paths. Fund the poster with at least two tokens of the program's test mint. Prepare worker and fee-recipient token accounts and enough Devnet SOL for transaction fees and test account rent. Run:

```sh
npx tsx scripts/evidence-devnet.mjs --probe
npx tsx scripts/evidence-devnet.mjs
```

The test drives the real app routes. A CSV with two rows, both headers and the sealed digest goes through a reviewer-approved payout. A different CSV with a missing row and required header goes through a reviewer-signed refund. The test checks the locked escrow, bad confirmation, contradictory review, replay, exact recipient balance deltas, escrow closure and on-chain reasoning hash. The JSON logs label test units and public transaction signatures.

## Recorded Devnet rehearsal, 8 December 2026

The upgrade ran against a dedicated Devnet deployment with a test SPL mint. Both the payout and refund closed escrow. The script checked rejection of a transaction from the wrong action, rejection of a review that contradicted a file finding, and refusal to settle an already-decided task. The receipt hashes matched the program's verdict records. [Devnet rehearsal program](https://explorer.solana.com/address/72mbLWcWRT5vQnb89j2WgXqsRuGT3RMC64hYquP9a4RN?cluster=devnet)

| Case | File findings | Settlement |
| --- | --- | --- |
| Valid file | 2 rows, both required headers and matching SHA-256 | 0.98 test tokens to the worker and 0.02 fee. [Devnet payout](https://explorer.solana.com/tx/4gozS5W2HJSSGnjePWtdv49DAQgyAUr415KFz8JtTLkucfZjc86yJarDaAFbTtP6zER39fH2HT6L1J2R84txmzxV?cluster=devnet) |
| Altered file | 1 row, missing `status` and mismatched SHA-256 | Full 1.00 test tokens refunded to the poster. [Devnet refund](https://explorer.solana.com/tx/56nTcXY8wbMgJjEcBVH9QA2oCHpokYcJ5LSxTpqdwqtcQmCqFWEjRf5B2TZdnVmAciJX9BjhNXAz3iGZwirjjjPG?cluster=devnet) |

Devnet rejected new sBPFv0 deployments. The rehearsal compiled the same contract with a fresh program address using Agave 4.3.2, cargo-build-sbf 4.4.0 and platform-tools 1.57. The binary reported ELF flags `0x3`. Only the isolated Devnet deployment used that address. [Solana sBPFv3 deployment update](https://solana.com/es/upgrades/sbpfv3-programs)

Gemini was disabled for this on-chain run. Automated tests exercised the advisory interface with controlled model responses. The optional Gemini draft command and live advisory requests still need a confirmed free-tier project for live validation.

## Race Updates requirements checked 8 December 2026

Superteam Vietnam lists this as a global progress-video bounty. To qualify, participate in a Winter Challenge workshop, live build or mentoring session, or register the project and actively build with Superteam Vietnam's support. Personal participation is separate from building this feature. [Official Race Updates listing](https://superteam.fun/earn/listing/build-station-winter-challenge-race-updates)

Videos run up to two minutes, in English or Vietnamese, with subtitles. Publish on X, LinkedIn or Facebook with the appropriate Superteam Vietnam and Solana tags and `#WinterChallenge #RaceUpdates`. Keep one Earn entry and add new updates to it. Record each public link and date, takeaways, relevant Superteam Vietnam participation, and credits. Judging weights progress and useful learning at 30% each, honest reflection at 20%, communication at 10%, and participation up to 10%. [Official Race Updates listing](https://superteam.fun/earn/listing/build-station-winter-challenge-race-updates)

The listing marks the 10 December 2026 opening and 19 January 2027 deadline as proposed. The stated 11:59 PM Vietnam deadline is 10:29 PM IST. The listing body mentions a 22 January announcement while the header displays 26 January. Check the organizer's current listing when entering. [Official Race Updates listing](https://superteam.fun/earn/listing/build-station-winter-challenge-race-updates)

A concrete takeaway to film is how an ambiguous text-only acceptance criterion became a check another builder can reproduce. Show the sealed row and header rule, the two files, the findings, and the signed decisions. Use the actual rehearsal proof and describe any failed attempts honestly.
