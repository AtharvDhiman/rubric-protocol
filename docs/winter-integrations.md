# Settlement monitoring and integrations

## Wallet activity and review flags

**My work** reads up to 50 public task records for the connected wallet, including tasks it posted and tasks it worked on. It refreshes every 30 seconds while visible and when the tab becomes visible. An accessible status message announces changes from the previous reading. This view follows the indexed task state. A task's dispute page reads its live dispute state directly from the program.

The evidence receipt API and file viewer flag attachments with identical SHA-256 digests within the displayed packet. The flag is advice for the reviewer. It establishes identical bytes and leaves the deterministic ruling unchanged. It also works when the file viewer displays a committed revision. The versioned evidence API reports duplicates in the original packet.

## Monitor settlement

`GET /api/health/verifier` reports verifier readiness. `GET /api/health/settlement` adds held and operational hold counts and compares the 12 most recently updated indexed tasks to the chain. It reports matching, disputed, mismatched, and unreadable tasks as distinct counts. An unreadable account represents missing evidence about the current state. A dispute is expected to supersede a submitted or held index state while review is open. A fresh healthy reading returns HTTP 200. Stale, unavailable, mismatched, or operationally held readings return 503. The monitor samples recent records and the existing operational holds. It does not count every unsuccessful RPC request or provide a full historical reconciliation.

## Signed webhooks

Apply the [additive WebhookDelivery migration](../web/prisma/upgrade/webhook-delivery.sql) or run `npm run db:push` on a dedicated test database. Configure one trusted HTTPS destination per worker with `RUBRIC_WEBHOOK_ENDPOINT`, a unique secret at least 32 characters long with `RUBRIC_WEBHOOK_SECRET`, and an ISO UTC time in `RUBRIC_WEBHOOK_FROM`. Run the worker periodically with these settings and the database and cluster for that deployment.

```sh
cd web
npm run webhooks:deliver
npm run webhooks:deliver -- --status
```

Each run discovers up to 20 indexed terminal tasks updated at or after the start time and delivers up to 20 due events. The event types are `task.settled` and `task.refunded`. The body includes the network, task ID, indexed transaction signature, and reasoning hash when there is a signed ruling. The queue records attempt count, delivery time, last HTTP status, and the next retry time. Workers atomically claim a due delivery, retry up to eight times with exponential delays starting at one minute, and stop after a successful 2xx. The event ID stays constant across retries and rescans. Receivers should deduplicate by that ID to handle a worker interruption after a receiver accepts the payload.

The receiver reads `Rubric-Timestamp`, `Rubric-Signature`, and `Rubric-Event-Id`. Run `verifyWebhookSignature(secret, timestamp, rawBody, signature)` before accepting the event. Use the exact bytes of the raw UTF-8 request body. The SHA-256 HMAC covers `<timestamp>.<rawBody>` with a five-minute freshness window. Verify that the event ID in the header matches the signed body. The worker follows no redirects and uses a five-second request timeout.

A loopback TLS rehearsal used the real Postgres worker and settlement records from the local Solana validator. The receiver independently verified the HMAC on all requests. It returned 503 for the first payout and refund deliveries, then 204 for both retries. Two concurrent workers delivered one retry per event. The final rescan sent zero events and `--status` recorded two delivered.

## Scoped rehearsal wallets

Add `--agent-scope` to the Devnet rehearsal script to exercise a signed poster approval across both bot-created escrows. The script stages both public tasks and authorizes their distinct task IDs, rubric hashes, amounts, deadlines, mint, deployment, and genesis. `verifyAgentApproval` checks the wallet signature, the pinned approval hash, its expiry, each permitted task, and the sum of the authorized base units. A repeated task ID or a changed term is rejected before the signer builds the funding transaction. Each approved task PDA can be funded only once by the program. [Devnet proof](winter-rubric-v2/devnet-v2-rehearsal.json)

The bot flow uses separate disposable posting and working wallets. The operator's signer owns the key and the authorization hash. The cap applies to the fixed manifest of bounties and is enforced by the guarded signing flow and task PDA uniqueness. The token cap excludes Solana transaction fees. An untrusted agent with the poster's private key could bypass this signing flow, so the poster key belongs in the trusted signer process. This rehearsal does not provision a hosted signing service or delegate arbitrary wallet authority.
