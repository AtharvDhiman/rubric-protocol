# Signed disputes and revisions

Use this flow with a separate test deployment of the disputes program. The poster or recorded worker can sign a dispute after the first submission and before the task deadline plus the existing settlement grace period. Opening requires a public reason and a public evidence reference. It pauses the selected task's ordinary verifier decision. Other tasks and milestones retain their own escrow state and settlement windows.

The worker can sign one revised submission before the reviewer decides. The revision is written to a separate dispute account. After its hash is committed, both versions are public and the original rubric and submission remain available. The app prepares the observations against the active submission and requires the appointed reviewer to sign a ruling pinned to that submission hash. Known deterministic findings must retain their measured results.

The program's admin appoints the dispute reviewer once per deployment with `initialize_dispute_policy`. The reviewer must be distinct from the escrow verifier and from both parties to the disputed task. The verifier can execute only the outcome and reasoning hash recorded by that reviewer. The signed decision, revision, and final settlement become visible on the task. The poster can reclaim an unresolved balance at the original deadline plus grace. Approval and refund are final once executed.

## Enable on a dedicated deployment

1. Deploy the current program and generated IDL to a separate test deployment. Leave the original program running for historical accounts. The new `Disputed` enum variant follows all existing variants. The policy, dispute, and revision commitments use separate accounts.
2. Add the `DisputePublication` table using `npm run db:push` on the dedicated rehearsal database, or apply the [additive SQL](../web/prisma/upgrade/dispute-publications.sql) through your Postgres migration workflow. It references the existing `Task` table and keeps the original task records intact.
3. Run the app with its new IDL (`RUBRIC_IDL_FILE`), program address, and `NEXT_PUBLIC_RUBRIC_DISPUTES=1`. Initialize the dispute policy with the app's dedicated test configuration. Use a separate verifier wallet and the configured reviewer wallet. `--initialize --disputes` in the rehearsal script initializes the policy for a fresh test deployment. Keep the disputes app available for any open disputes until they settle or become eligible for reclaim before disabling the flag.
4. Use **Dispute and submission history** on the submitted task. The worker can stage files with a signed intent, then sign the revision on-chain. The reviewer inspects the committed evidence, signs the review and commits the on-chain decision. **Settle signed decision** submits the recorded ruling. Retrying after a chain confirmation delay recovers the existing receipt.

`GET /api/v1/tasks/<record-id>/dispute` serves the committed status, policy reviewer, original and revised submission hashes, approved outcome, reasoning hash, and published observations. The evidence API and client verify the final signed receipt using `reviewedSubmissionHash` when a revision was used, while still returning the original `submissionHash`.

## Rehearsal

```sh
cd web
npx tsx scripts/evidence-devnet.mjs --local-validator --initialize --v2 --disputes --milestones
```

The isolated local validator and fresh Postgres database verified a revised payout and a disputed refund. A payout released 980,000 base units to the worker and 20,000 to fees. A refund released 1,000,000 base units to the poster with zero fee. The test checked that the sibling escrow stayed funded after the first payout, both escrows closed at settlement, ordinary verification rejected both disputed records, an unauthorized revision and a contradictory ruling failed, and repeating settlement returned the same signature. The SDK returned `valid` for both receipts using reasoning hashes checked against the chain.

The default program suite passed 52 with three cases reserved for the short-grace build. The short-grace suite passed all 55, including reclaim of an unresolved dispute at the original deadline plus grace. Chromium displayed the signed decision on desktop at 1360px and mobile at 390px. The browser check exercised keyboard refresh and confirmed there was no horizontal overflow or runtime error. Wallet signing and settlement were exercised through the rehearsal CLI and task API. [Local transaction proof](winter-rubric-v2/dispute-rehearsal.json) · [Desktop revision and approval](winter-rubric-v2/dispute-desktop.jpg) · [Mobile refund](winter-rubric-v2/dispute-mobile.jpg)

The same signed revision payout and disputed refund also ran on a separate public test deployment. [Devnet receipts and explorer links](winter-rubric-v2.md#public-devnet-rehearsal)
