# Rubric

**Pay on proof, not on trust.**

Rubric is an escrow protocol on Solana for work that is too subjective for a
deterministic check but still needs trustless payment.

A poster writes the acceptance criteria as numbered clauses, funds a USDC bounty,
and seals it. The clause hash and the money lock into a program-derived address in
the same transaction. From that moment the criteria are fixed — a PDA has no
private key, so nobody can rewrite them afterwards. Not the poster, not the worker,
not us.

A worker submits. An AI judge reads only the sealed clauses and the submission and
rules on each clause in the open. On approval the program releases the escrow to
the worker minus a 2% fee. On rejection it refunds the poster in full. Either way
the reasoning is public and its hash is on-chain.

---

## Evidence tasks on Devnet

Use the [evidence workflow](docs/winter-evidence.md) to seal CSV and SHA-256 file checks, collect clause findings, and settle through an independent wallet-signed review.

## Status

The Winter branch adds a [versioned evidence and signed-review workflow](docs/winter-rubric-v2.md) for Devnet.

| Part | State |
| --- | --- |
| Anchor program (5 core instructions + admin controls: verifier rotation, fee destination, bounty cap, pause) | **Compiles clean** on Anchor 1.1.2 — no warnings |
| 51 integration tests (every guard mutation-checked) | **49 pass** on a default build and 2 more need the `short-grace` test build (`npm run test:grace`) — see [docs/security-review.md](docs/security-review.md) |
| Judge (`web/lib/verifier.ts`) | Working, in production. **19/19 pass**, and it has ruled on a real devnet task and released escrow |
| Canonical hashing | Working. 25 tests pass, including a pinned golden digest |
| API routes + Prisma schema | Written; compile and typecheck clean |
| Frontend (4 screens) | Built. `next build` passes |
| Devnet deploy | **Live** at `F2Uo5JUfGQtho8s9ZbwcpWBd8iJ4XvBqamUaqdjcrRxz`, config initialized |
| Verifier operations: a wallet health check, a keyless retry script, key rotation with no gap, and a planner for the admin multisig | Built and tested. See [docs/verifier-runbook.md](docs/verifier-runbook.md). **The alert needs an external monitor you set up** — nothing here sends one |
| Judge resilience (backoff, opt-in fallback model, outages recorded as "not a ruling") and human review of held tasks | Built and tested; review is **off unless `REVIEWER_ADDRESSES` is set**. See [docs/dispute-design.md](docs/dispute-design.md). The review panel has not been exercised with a real wallet |
| Traction figures computed from the chain (a read-only script, a `/stats` page and `/api/stats`), and a launch plan | Built and tested, and seen only on devnet, where the page is headed **TEST NETWORK — NOT TRACTION**. The figures are activity, not demand, and the team's own wallets are set aside only if declared in `TEAM_WALLETS`. See [docs/launch-plan.md](docs/launch-plan.md) |

**Verified by running it:**

- `anchor build` — clean, zero warnings, on anchor-cli 1.1.2 / Solana 3.1.10 / Rust 1.89.0
- `anchor test --validator legacy` — **49 passing, 2 pending** against
  `solana-test-validator`; the 2 pending run under `npm run test:grace`, which builds
  the test-only `short-grace` feature. Plain `anchor test` does not work on
  anchor-cli 1.x: it defaults to surfpool, which is not installed.
- `next build`, `tsc --noEmit` and `eslint` all clean; 870 web tests pass (7 more
  call the live judge API and run only when opted in)
- `.next/static` contains no reference to `VERIFIER_SECRET_KEY` or `ANTHROPIC_API_KEY`

All four screens render against a real Postgres, and the Task PDA shown on
`/task/[id]` was checked against an independent derivation — the TypeScript and
the Rust seeds agree.

The judge's live tests are opt-in because they consume API quota, not because
they cost money — the default provider is Gemini's free tier. Run them with:

```bash
RUN_JUDGE_TESTS=1 npx vitest run lib/verifier.test.ts
```

All 19 passed on `gemini-3.1-flash-lite`. Be precise about what that covers: 12
of the 19 are offline guard tests that never touch the network, and 7 call the
real API — 3 prompt-injection fixtures plus 4 that check the judge approves
compliant work, rejects non-compliant work, refuses an empty submission, and
does not invent criteria no clause covers. That run used flash-lite rather than the default
`gemini-2.5-flash` only because the default's free quota was exhausted at the
time; the prompt, the schema and every guard are provider-independent, and a
weaker model clearing the adversarial cases is the stronger result. Re-run it on
the default once quota resets to confirm — quota exhaustion is reported as a
skip, not a failure, so a green run with skips means "rate limited", not "passed".

Checked against live devnet: the config PDA is initialized (admin, 2% fee,
Circle's devnet USDC as the bounty mint), and the keypair in `VERIFIER_SECRET_KEY`
resolves to the same pubkey as the on-chain `config.verifier_authority` — so this
server is the only account whose verdicts the program will accept.

**The round trip is now verified**, against a local validator:

```bash
npx dotenv-cli -e .env.e2e -- npx tsx scripts/e2e-flow.mjs
```

It drives the real API routes over HTTP against a real deployed program, standing
in for the browser wallet with a keypair, and checks token balances on-chain at
every step. What it proved, in one run:

| Step | Result |
| --- | --- |
| Seal a funded rubric | 5 USDC left the poster, escrow ATA holds 5 |
| Submit with no signature | rejected, 401 |
| Submit signed by the wrong wallet | rejected, 401 |
| Submit signed correctly | accepted; server and client hashes agree; chain says `Submitted` |
| Judge rules | `approved` → `SETTLED` |
| Payout | worker received **4.90 USDC** — the bounty less the 2% fee — and the escrow account was closed |
| `reclaim_expired` on an expired task | poster got the **full 2 USDC** back, no fee on a refund, escrow closed |

This was blocked for a long time on devnet USDC, which needs Circle's faucet. A
local validator with a mint we control removes that dependency, and the program,
the routes and the judge are all the real ones.

**The browser wallet path is verified too**, in a real browser against the same
local validator. Driving a real Phantom install in an automated test is not an
option — it needs a password to unlock, and a test should not be typing passwords
into a wallet — so `scripts/mock-wallet.js` implements the surface
`PhantomWalletAdapter` actually calls. The app's wallet-adapter code runs
unmodified and detects it exactly as it detects an extension. What that exercised,
clicking through the real UI:

| Step | Result |
| --- | --- |
| Wallet detection | picker shows **Phantom DETECTED**, Solflare NOT INSTALLED |
| Connect | chip shows the connected address |
| **Declined signature** | "SIGNATURE DECLINED — Nothing was sent and nothing was charged", and **zero** transactions signed |
| `signMessage` prompt | signed the real worker-auth message, "This signs your work onto a task. It does not move any funds." |
| Transaction | signed, broadcast, confirmed; task became `SUBMITTED` |
| Judge and payout | `SETTLED`, and **5.88 USDC** — a 6.00 bounty less the 2% fee — arrived in the browser wallet |

### And then it ran for real

Everything above used a local validator and a mock wallet. The same sequence has
now run on **devnet, through the deployed site, signed by a real Phantom
extension** — which was the last untested thing in the project.

A poster sealed *"Label 200 warehouse shelf photos"* with a 1 USDC bounty. A
worker on a different wallet submitted through https://rubric-protocol.vercel.app,
approving the worker-auth message and the transaction in Phantom. The deployed
judge ruled on all three sealed clauses and cited the submission for each one:

| Clause | Ruling | What the judge cited |
| --- | --- | --- |
| Every barcode legible and in focus | PASS | *"Every barcode was checked at full resolution…"* |
| Blurred images excluded, not guessed at | PASS | *"9 frames were too blurred to read — those are excluded…"* |
| Exactly one label per image | PASS | *"verified with a uniqueness check on image_id"* |

Approved at confidence 95. **0.98 USDC** — the bounty less the 2% protocol fee —
left the escrow PDA and arrived in the worker's wallet.

Two transactions, seven seconds apart: `VM3AMpJg…` was `submit_work`, `3uHXGToS…`
was the verifier settling. Both are on devnet and open in Explorer.

**What is still unverified:** a Solflare build. Only Phantom has been exercised
by a real extension.

### One operational fact that is not obvious

**The verifier wallet needs its own SOL**, separately from any user's. It signs
`submit_verdict`, and a transaction costs a fee whoever sends it.

This is worth stating plainly because of how it fails. When that wallet empties,
the judge keeps working and keeps ruling correctly — every task simply comes back
`HELD` with "the settlement transaction did not land". It reads as a broken AI,
and it is an empty wallet. It cost a debugging cycle to find the first time, and
nothing in the interface will tell you.

Fees are ~0.000005 SOL, so a small balance lasts a very long time — but it is not
infinite, and there is no alarm.

## Using it

Live at **https://rubric-protocol.vercel.app**. It runs on Solana **devnet**, so
everything it moves is test money — but the program, the escrow and the judge are
all real.

**Before anything else**, in Phantom: Settings → Developer Settings → Testnet
Mode → **Solana Devnet**. Nothing works otherwise, and the failure is confusing
rather than obvious — a devnet address looks identical to a mainnet one, so the
wallet shows a zero balance and no warning at all.

Then fund the wallet:

- **devnet SOL** from https://faucet.solana.com — a fraction of a SOL is plenty;
  it pays transaction fees and account rent
- **devnet USDC** from https://faucet.circle.com (Solana Devnet) — only if you
  intend to post work. A worker needs no USDC.

### If you are posting work

1. **Create** → write the acceptance criteria as numbered clauses. Be specific.
   The judge rules on exactly these words and nothing else, so a vague clause is
   a vague ruling — and you cannot fix it afterwards.
2. Set a bounty and a work window, then **Seal**. The confirmation shows the
   exact canonical text and its SHA-256 before you sign; check it, because this
   is the last moment anything can change.
3. Approve in your wallet. The clause hash and the money are now committed
   on-chain. **Neither you nor the protocol can edit the criteria after this** —
   that is the entire point of the thing.
4. When a worker submits, the judge rules automatically and the escrow settles
   itself. You do not approve the payment; the sealed clauses already did.
5. If nobody submits and the window closes, **Reclaim escrow** returns your
   bounty in full, with no fee on a refund.

### If you are doing the work

1. Open a task from **the docket** and read the sealed clauses. That is the whole
   contract — there is no other spec, and nothing hidden.
2. Deliver against them and paste your work into the submission box. The judge
   cannot open files or follow links, so what you write is what it rules on:
   specific counts, named methods and honest caveats are evidence, and a bare
   "done, all good" is not.
3. **Submit work.** Your wallet prompts twice: first a message signature proving
   the submission is yours (it moves nothing), then the transaction that commits
   its hash on-chain.
4. The verdict usually lands within seconds, clause by clause with the reasoning
   quoted. If every clause passes, the escrow releases to you immediately, less
   the 2% protocol fee.
5. If it is rejected, the reasoning is public and cites the specific clause that
   failed. If the judge is not confident enough, the task is **held** and no
   money moves in either direction until a human looks at it.

### A warning your wallet will show

Phantom flags the site as a possible risk. That is a **domain reputation** check,
not an analysis of the transaction: the domain is new and `*.vercel.app` is
heavily abused for phishing, so anything new in that namespace is treated with
suspicion. Before approving anyway, check the simulated balance change — a
submission should move nothing but a fraction of a cent in SOL.

### The program keypair

`target/deploy/rubric-keypair.json` is what lets you **deploy**
`F2Uo5JUfGQtho8s9ZbwcpWBd8iJ4XvBqamUaqdjcrRxz` the first time on a cluster. It is
gitignored because until that deploy, whoever holds it could deploy different code
at this address first.

**Once deployed it authorises nothing, and losing it does not stop upgrades.** An
earlier version of this section said it did. That was wrong, and it was tested:
on a local validator I deployed with the keypair, deleted it, and upgraded the
program using only its public address and the upgrade authority; an upgrade by any
other key was refused. Upgrades are authorised by the program's **upgrade
authority** — that is the key (or multisig) that must never be lost or leaked,
because whoever holds it can replace the program and take every escrow.

The keypair is still needed to deploy the *same address* to a **new** cluster, so
reusing this devnet id on mainnet would mean keeping a development key. For
mainnet, generate a fresh program keypair on the deploy machine instead
([docs/mainnet-checklist.md](docs/mainnet-checklist.md), Phase 1).

---

## Architecture

### What lives on-chain, and why

The chain holds only what has to be tamper-proof:

| Account | Holds |
| --- | --- |
| `Config` (singleton PDA, seeds `[b"config"]`) | admin, verifier authority, bounty mint, fee bps, fee destination |
| `Limits` (singleton PDA, seeds `[b"limits"]`) | the bounty cap and a pause switch, both set by the admin. `create_task` **requires** it. Pausing stops new deposits only — it can never trap money already in escrow |
| `Task` (PDA, seeds `[b"task", creator, task_id]`) | creator, worker, mint, **rubric hash**, submission hash, bounty, deadline, state, verdict |
| Escrow | an associated token account whose **authority is the Task PDA** |

The escrow ATA is derived from the Task PDA by an Anchor constraint. It is never
accepted as an account passed in by the client. That single constraint is what
stops an attacker offering their own token account as "the escrow" and having the
bounty deposited into their wallet.

`Settled` and `Refunded` are terminal. Every instruction requires an explicit prior
state and none accepts a terminal one, so escrow cannot leave a task twice.

A task can also leave `Submitted` without a verdict, but only after the deadline
plus a seven-day grace period. That door exists because anyone may call
`submit_work`, so anyone can push every open task into `Submitted`; without it, a
griefer plus a lost verifier key would freeze every escrow in the protocol
permanently. A verdict takes seconds, so in normal operation it never fires.

### What lives off-chain

Postgres holds the things the chain deliberately does not: the clause prose behind
`rubric_hash`, the submission text behind `submission_hash`, and the verdict
reasoning behind `reasoning_hash`.

**The database is a cache and a content store, never a source of truth about
money.** If it disagrees with the chain, the chain is right. The confirm and verify
routes both re-read the chain before advancing any row, and the verify route
refuses to judge a task whose stored clauses do not hash to what was sealed.

### The flow

```
poster                     server                       chain
  |                          |                            |
  |-- POST /api/tasks ------>| canonicalize + hash        |
  |<-- { taskId, hash } -----| store row as PENDING       |
  |                          |                            |
  |-- create_task (signed by the poster's own wallet) --->| Task PDA + escrow
  |-- POST /confirm -------->| re-read chain, compare hash|
  |                          | mark OPEN                  |
worker                       |                            |
  |-- POST /[id]/submit ---->| store content, return hash |
  |-- submit_work (signed by the worker's own wallet) --->| state = Submitted
  |-- POST /confirm -------->| re-read chain, mark SUBMITTED
                             |                            |
                             |-- runVerdict()             |
                             |-- submit_verdict --------->| pays or refunds
```

The server signs exactly one instruction: `submit_verdict`. Posters and workers
sign their own transactions — the signature is what binds the payout address to
the worker, so the server must not do it for them.

---

## Repo layout

```
programs/rubric/src/
  lib.rs                    program entry, one function per instruction
  state.rs                  Config, Limits, Task, TaskState, VerdictRecord
  errors.rs                 every failure mode, named
  constants.rs              seeds, fee ceiling, hard bounty ceiling, work-window cap
  instructions/             one file per instruction
tests/rubric.ts             51 integration tests
web/
  lib/verifier.ts           the judge
  lib/hash.ts               canonical rubric hashing — load-bearing
  lib/server/               server-only: verifier keypair, Anchor client
  app/api/                  API routes
  app/(app)/                docket, create, task/[id], my-work, stats, review
  scripts/traction-report.ts  traction figures from the chain; signs nothing
  components/               design-system components
  DESIGN.md                 the authority for all UI
```

---

## Running it locally

### 1. Toolchain (Windows → WSL2)

Anchor has **no supported native-Windows build**. Both Anchor's and Solana's docs
say to use WSL2:

> "To develop Solana programs on Windows you **must** use Windows Subsystem for
> Linux (WSL)." — solana.com/docs/intro/installation

In PowerShell **as Administrator**, then reboot:

```powershell
wsl --install
```

Then, inside the Ubuntu terminal:

```bash
sudo apt-get update
sudo apt-get install -y build-essential pkg-config libudev-dev llvm libclang-dev protobuf-compiler libssl-dev

curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
. "$HOME/.cargo/env"
rustup toolchain install 1.89.0
```

Install the **pinned** Solana CLI. Do not use the `stable` URL — that currently
resolves to the Agave 4.x line, which Anchor 1.1.2 is not tested against:

```bash
sh -c "$(curl -sSfL https://release.anza.xyz/v3.1.10/install)"
```

Install Anchor via avm. **Check the org in this URL against
[anchor-lang.com/docs/installation](https://www.anchor-lang.com/docs/installation)
before running it** — the repo moved from `coral-xyz` and `cargo install --git` is
a supply-chain surface:

```bash
cargo install --git https://github.com/otter-sec/anchor avm --force --locked
avm install 1.1.2
avm use 1.1.2
anchor --version    # expect: anchor-cli 1.1.2
```

Node must be installed *inside* WSL; the Windows-side Node does not count:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
nvm install 22
```

**Move the repo into the WSL filesystem** (`~/rubric`), not `/mnt/d/Rubric`.
Building on `/mnt/` is an order of magnitude slower, and `inotify` does not fire
for edits made by Windows applications to files under `/mnt/`, so **Next.js hot
reload will silently not work**.

### 2. Program

```bash
anchor build
anchor keys sync    # rewrites declare_id! and Anchor.toml with the real program id
anchor build        # again, so the id is baked in
anchor test --validator legacy   # the integration suite, on solana-test-validator
```

`Anchor.toml` must contain `[test]` with `upgradeable = true` (it does). The test
validator deploys the program immutable otherwise, and `initialize_config` — which
only accepts the program's upgrade authority — then refuses every caller, so the
suite dies in `before all` with `NotAdmin`.

The grace-period tests (`reclaim_expired` out of `Submitted`) need a **test-only**
build with a 6-second grace instead of 7 days:

```bash
npm run test:grace   # anchor build -- --features short-grace, then the suite
```

Never deploy a binary built with `short-grace`. It would let a poster reclaim a
bounty seconds after the deadline from work the verifier had not yet ruled on.

### 3. A database for local development

If you have no Postgres to hand, run one inside WSL. Use a port other than 5432
so it cannot collide with anything already on the host:

```bash
sudo apt-get install -y postgresql
sudo sed -i "s/^port = .*/port = 5433/" /etc/postgresql/*/main/postgresql.conf
sudo pg_ctlcluster 18 main restart
sudo -u postgres psql -p 5433 -c "CREATE ROLE rubric LOGIN PASSWORD 'rubric_local_dev';"
sudo -u postgres psql -p 5433 -c "CREATE DATABASE rubric_dev OWNER rubric;"
```

Two things that will otherwise cost you an afternoon:

- **WSL2 shuts an idle VM down, and takes Postgres with it.** The app then says
  "the record store is unavailable" with nothing apparently wrong, and the next
  command you run silently restarts the VM so it looks fine again. Keep a
  process alive inside the distro, or set `vmIdleTimeout` in `.wslconfig`.
- **Run the Prisma CLI inside WSL, not from Windows.** Prisma 7 splits in two:
  the client uses the `pg` driver adapter and reaches a WSL database from
  Windows without trouble, but the CLI uses a Rust engine that cannot, and fails
  with `P1001: Can't reach database server` at every address you try. So
  `db push` and `db:seed` belong in the distro; `npm run dev` can stay on
  Windows.

### 4. Web

```bash
cd web
npm install
cp .env.example .env.local   # then fill it in
npm run sync:idl             # copies the built IDL out of target/
npm run db:push
npm run db:seed              # optional: demo records so the UI renders
npm run dev
```

The app runs without the program deployed — record pages read from Postgres. Only
the chain-touching actions will report that the IDL or program id is missing.

---

## Known limitations

Read this section before putting real money anywhere near this.

**1. A single verifier key is the centralization point.** One key, held by this
server, is the only account the program accepts a verdict from. Whoever holds it
can approve or reject any submitted task, which means they can direct every
escrowed bounty in the protocol. The admin can be a multisig; the verifier cannot —
it is one hot key, with no timelock and no second opinion. v2 replaces it with
multi-agent consensus; until then this is the protocol's single largest trust
assumption and it is not hidden.

Three things bound the damage:
- The bounty cap is held on-chain in `Limits`, launched at 50 USDC, and the admin
  can change it — but never above a 1,000 USDC ceiling that is compiled into the
  program. **It bounds one task, not the total:** anyone may claim any open task, so
  a compromised key can reach the cap times the number of open tasks. Size a launch
  around the *sum* of open escrow. An admin-only pause stops new deposits (and
  nothing else) if you need to stop the growth of exposure.
- `set_verifier_authority` lets the admin revoke a leaked key in one transaction
  without redeploying.
- The key can be **operated**, which is a different thing from trusted. A health
  endpoint reports whether the wallet can still pay for verdicts (an empty wallet
  used to look exactly like a broken judge), the app refuses to spend judge quota it
  cannot settle, rotation has no window in which verdicts bounce, and a planner
  checks an admin action against the chain before the multisig signs it. All of it is
  in [docs/verifier-runbook.md](docs/verifier-runbook.md). The low-balance alert is
  an **external monitor you must set up**; until you do, it does not exist.

None of these makes it decentralized. They make it survivable.

**2. The program is unaudited.** It compiles clean and passes 49 integration
tests (51 with the test-only build), and it is deployed to devnet — but no third
party has reviewed it. Tests prove the failures I thought to write down. They
say nothing about the ones I did not. Do not put real money on this.

**3. The judge can be wrong.** It is a language model reading prose. The confidence
gate (default 70) routes uncertain rulings to a human instead of settling them, and
the code refuses to settle on any internal contradiction — but a confidently wrong
verdict will pay or refund the wrong party. There is no appeal mechanism on-chain.

**4. The judge's free tier is rate limited, and a limited judge holds tasks.**
Gemini's free tier allows roughly 20 requests per minute. Past that the API
returns 429. The judge now backs off with jitter, waits out a short rate limit
the API itself names, and can fall back to a second Gemini model
(`JUDGE_FALLBACK_MODEL`, off unless set). If it still cannot be asked, the task is
held, and the page says **"This is not a ruling on the work"**: no verdict or
confidence is recorded, and `scripts/retry-stuck.ts` can judge it again once quota
returns. That is the safe failure, but it is a delay, and during a busy demo it can
still look like the judge has stopped working. The fallback is asked only when the
first model gave **no answer**, never because of what it said, so it cannot be used to
shop for a more agreeable judge. Two consequences worth knowing before you show this
to anyone:

- Pick the model deliberately. The newest `gemini-3.x` flash models have the
  tightest free allowance; `gemini-2.5-flash` is the default here because its
  free quota is far larger and it answers this workload in about 1.5s.
- The live test suite paces itself at 4s between calls for the same reason. A
  quota failure in those tests is reported as a skip, not a failure, because a
  429 says nothing about whether the judge rules correctly.

**5. Disputes are minimal.** A task the judge could not settle is HELD, and a
**reviewer** (a wallet on `REVIEWER_ADDRESSES`; off unless set) can rule on it: they
mark each sealed clause pass or fail with a reason, the outcome follows from the
clauses, and the ruling is published, hashed on-chain and labelled as human. But a
reviewer is exactly as trusted as the verifier key, which signs the on-chain verdict,
so this is operational dispute handling and **not decentralisation**. There is no
assignment, no quorum, no notification, and no appeal of a human ruling. And a verdict
that has already landed **cannot be contested**: `Settled` and `Refunded` are terminal
in the program, and a challenge window would need either an off-chain delay the chain
does not enforce or new on-chain instructions that deserve their own audit
([docs/dispute-design.md](docs/dispute-design.md)). If a held task is never ruled on,
the poster can reclaim the bounty once the deadline plus seven days has passed,
whatever the merit of the work, and the task page says so.

**6. The clock is the validator's.** `Clock::get()` is not a precise wall clock;
deadlines are accurate to within a slot or so, which is fine at hour granularity.

**7. A closed destination token account delays settlement.** `submit_verdict`
requires the worker's, the poster's, and the fee destination's token accounts to
exist, on both the approve and reject paths. If one is closed, the verdict
transaction fails. The verifier recreates any missing account idempotently in the
same transaction, which closes the race — but a determined party could still hold
up their own settlement, and the grace-period reclaim is the backstop.

**8. Dust sent to a settled task's escrow address is unrecoverable.** Once a task
settles, its escrow account is closed and the task is terminal. ATA creation is
permissionless, so anyone can recreate that address and send tokens to it, and no
instruction will ever sign for it again. Do not retry a deposit against a settled
task.

**9. Task ids are sequential per creator, so a specific id can be blocked.** The
escrow uses `init`, which fails if the account already exists. Someone who
predicts `(creator, task_id)` can pre-create the escrow ATA and make that one id
unusable. The cost is theirs (rent per blocked id), the poster simply gets the
next id, and no funds are at risk — but it is a cheap nuisance.

**10. `initialize_config` must be run by the program's upgrade authority.** This is
enforced on-chain, and it is what stops a bystander from front-running the setup
transaction and installing themselves as admin and verifier. The consequence: do
not make the program immutable before initializing the config, or the deployment
is unusable.

**11. Nothing on the landing page is a measurement.** Each figure carries a TARGET
(a goal for the beta) or BY DESIGN (a property of the code) tag beside it, and they live
in `web/lib/constants.ts`. The scripted verdict log and the hero instrument are
**illustrations**, headed EXAMPLE, and are not a live feed or a real matter. A test fails
if a timing is stated without being marked as a target, if the word LIVE returns, or if a
record number or the launch cap is hard-coded. The real, measured figures are on the
docket and come from real verdicts.

**Sample data never appears on mainnet.** When `NEXT_PUBLIC_SOLANA_CLUSTER` is mainnet,
demo mode is off even with no database (the app says "record store unavailable"), sample
rows are excluded from every list, total and lookup, the seed scripts refuse to run, and
every screen carries an "unaudited program, bounties capped at N USDC" banner with the
live on-chain cap. The check **fails closed**: any value containing "main" counts, because
the cluster helper reads an unrecognised value as devnet and a typo would otherwise switch
the protection off. Sample rows are recognised by the `demo-` id prefix, a creator nobody
holds, or the seed script's placeholder signature, because `npm run db:seed` used to write
fake settled matters under ordinary ids that nothing marked as samples. **A database that
was already seeded that way keeps those ids**: on mainnet they are excluded anyway, and off
mainnet they are not labelled, so do not run `db:seed` against a database you care about.

**13. The beta runs on a shared hosting address, and wallets may warn about it.**
Wallets such as Phantom can warn about a domain they have not reviewed yet, and about a
transaction they cannot predict. Phantom's documentation does **not** say shared hosting
domains are treated differently, and I could not reproduce either warning, so nothing here
claims a cause. On a shared hosting address the app shows a short notice next to the three
buttons that sign a transaction. It tells people what to check and to not sign if anything
does not match; it never tells anyone to ignore a warning. Moving to a domain of your own
needs no code change: see [docs/custom-domain.md](docs/custom-domain.md).

**12. Nothing retries a stuck verdict on its own.** Verification is triggered once,
by the worker's own browser tab. If that call fails or the tab is closed mid-judge,
the task waits. `web/scripts/retry-stuck.ts` re-runs it, but a person (or a job you
schedule) has to run it. Until then the worker waits, and if it is never judged the
poster can `reclaim_expired` a week after the deadline and take the bounty back
**even though the work was done and nobody read it**. The retry script needs no key
and is built to stop rather than push on, but it is not an automatic safety net.

---

## Deploying to devnet

```bash
solana config set --url devnet
solana airdrop 2
anchor build
anchor deploy --provider.cluster devnet
```

### The devnet deployment

```
Program Id   F2Uo5JUfGQtho8s9ZbwcpWBd8iJ4XvBqamUaqdjcrRxz
ProgramData  5fhXV18Qs7U5dtfaRL2neoa2sAMezKr6Pjuuxmc23QiH
Config PDA   4q6XLrWj6FTJA2YnC5S9ZKDEahMVTEYZ6mX9td35fMX2   (initialized)
Data length  352,376 bytes      Rent  2.45374104 SOL
```

Deployed with `--max-len` at exactly the binary size. This section used to say the default
allocates twice that and that the deployment could therefore only ever be upgraded to a
binary of the same size or smaller. **Both were wrong.** The CLI's default is the binary's own
length, and an upgrade to a larger binary extends the account automatically and charges the
extra rent (checked on devnet with throwaway programs: 32,736 more bytes cost about 0.17 SOL).
The current source builds to 385,112 bytes, larger than this deployment's 352,376, so
upgrading it will need that extra rent.

Do **not** `solana program close` this program to redeploy it: a closed program id can never
be reused (*"Program ... has been closed, use a new Program Id"*), and the web app, the
`Config` and every task name this address.

**Whoever holds the upgrade authority is the only account that can initialize the
config.** That falls out of the front-running fix in `initialize_config`: the
signer must equal `program_data.upgrade_authority_address`. So before the admin
can be a wallet you control, the upgrade authority has to be moved to it:

```bash
solana program set-upgrade-authority F2Uo5JUfGQtho8s9ZbwcpWBd8iJ4XvBqamUaqdjcrRxz \
  --new-upgrade-authority <YOUR_WALLET> --url devnet
```

Then initialize the config once, **from the wallet that holds the upgrade
authority** — the instruction requires the signer to be that account:

```bash
solana-keygen new --no-bip39-passphrase -o verifier.json
solana-keygen pubkey verifier.json
```

Put that pubkey in `initialize_config`, and the secret key in
`VERIFIER_SECRET_KEY`. **Never commit `verifier.json`** — `.gitignore` already
excludes it.

**Do not deploy to mainnet from this repo's tooling.** That step is yours to run
deliberately, after an audit, and after testing on devnet with a $1 bounty.

### Devnet smoke test

1. Create a task with three clauses and a 1 USDC bounty. Check the confirmation
   modal's hash matches what `/api/tasks` returned.
2. Open `/task/[id]`. Confirm the clause hash on screen matches the `rubric_hash`
   on the Task PDA in Solana Explorer.
3. Submit deliberately non-compliant work. Watch it get REJECTED with a cited
   clause, and the bounty return to the poster.
4. Create another. Submit compliant work. Watch it settle to the worker minus the
   2% fee.
5. Create a third with a short window, let it expire, and reclaim it.

### The 90-second demo

Open a sealed task → submit deliberately non-compliant work → watch it get
REJECTED on-chain with the cited clause → submit compliant work → watch payment
land in under a second.

---

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for scope, setup, the checks
to run, and how to report a security issue privately.

## License

MIT. See [LICENSE](LICENSE).
