# Transaction categorization

How AI categorization in `src/app/modules/banking/categorization/` works, and the rules that keep it safe. Configuration variables are in `src/app/core/config/config.schema.ts`.

## Record and lifecycle

PostgreSQL is the record; BullMQ only schedules work.

- The input hash covers only classification-relevant fields (no correlation id, hints or dates, and only the amount's sign). A provider upsert that changes references, balances, timestamps, dates or the size of the amount (a pending payment that books, a card hold that settles) must not trigger a model call. A fixed row's hash is pinned in the input spec.
- Sync decides whether a row's input changed by hashing the stored row and the incoming one with the current rules, never by comparing against the stored hash, so a change to what the hash covers re-queues nothing.

- A sync change to a hashed field sends a row back to `PENDING` unless it is `MANUAL`, keeping its category until the new one lands; a change to anything else keeps category and status. A row that stops being an own transfer goes back to `PENDING` with no category.

- The worker claims a job's `PENDING`, `FAILED` and `SKIPPED` rows in one guarded update and every write is conditional on id, input hash and non-manual source (claim time too, once claimed), so stale jobs overwrite nothing newer.
- A row keeps its category, even one given for an older input, until a new one is applied: neither a claim nor a failed call clears it.
- A stale `PROCESSING` claim counts as abandoned and can be claimed again (`src/app/modules/banking/categorization/category-fields.ts`). The worker renews the claims of the rows still waiting before every model call after the first, so a second worker never takes a long batch.
- A database commit and a Redis enqueue are not atomic: the hourly sweep re-enqueues rows still waiting, including rows written without an enqueue.
- A categorize job's id hashes its row ids and input hashes. Finished and failed categorize jobs are removed, so an identical batch is dropped only while its job is waiting, delayed or active.
- `NEEDS_REVIEW` is an ordinary category meaning "purpose unknown, evidence conflicts, or no category covers it", including a merchant known only by name. A provider or queue failure is not a category: rows stay `PENDING`, `FAILED` or `SKIPPED`. Its `categorySuggestions` are options for the owner, never the category.
- Never erase a completed category (including one the list no longer has) in a response shim, sync reset or worker path; guard resets with the row's current status and hash.

## Merchant identity

`merchantKey` and `displayDescription` are derived from retained bank text at sync. A bare payment processor does not identify the business it collects for. A structured SEPA direct debit can supply that identity when its remittance begins with one explicitly named legal entity, bounded before the locality/reference tail, and its declared counterparty is absent or a processor. Display and key derivation share this evidence extractor; arbitrary notes, narrative remittances, multiple entities and a declared nonprocessor counterparty do not qualify.

The counterparty name comes only from the party the direction names, never from the opposite party, which may be the account holder (`banking-invariants.md`, provider field normalization). So debits without a named payee (fees, cash withdrawals) are keyed by their bank text, less a trailing legal form.

A change to the key's output needs a migration that backfills the stored keys of `bank_transactions` (reading `transactionType` too), `merchants` and `bank_account_join_undo_rows`, or one merchant's old and new rows split.

### Key normalization

Bank text varies between rows of one merchant, so the key drops what varies:

- Card terminals append their number, spaced ("Example Rail 201") or glued ("Example Burger00632"). Glued, only four or five digits right after a letter count, since shorter tails are often part of the name ("Example R10").
- A card payment, by its type or card line, can end in a till code: a spaced C and one or two digits ("Example Market 0018 C21"). Web search and merchant identification drop it too.
- Banks cut a processor tail ("Example Shop via Example Pay", "… by Example Pay") at varying lengths, so the whole tail goes.
- Banks cut long names mid-word, which can leave one letter of a legal form after an entity word ("Europe S"); that letter goes with the form.
- In an all-caps name a two-letter legal form ("SA") could be a surname ("MARIA SA"), so it goes only when at least two words remain.

## Pipeline order

Read `CategorizationPipeline` before explaining a result.

Own transfers and currency exchanges never reach the model, and `MANUAL` rows are never claimed or overwritten. Every other row goes to the model with its full sanitized input and the user's history, without fixed rules. An owner who turned AI categorization off (`accounts.aiCategorizationEnabled`) has no row sent: `CategorizationScheduler` marks rows still waiting `SKIPPED`, so those without a category stay uncategorized; a queued or retrying job checks the switch before each call. Turning it back on sends them at once, or at the hourly sweep; the settings reply doesn't wait for that queueing, since a late reply could overwrite a newer save in the client's cache. A sync hands back every row it wrote, changed or not, so rows already `SKIPPED` are read separately and not written again. The hourly sweep takes `SKIPPED` rows of owners whose switch is on, because it can turn back on while a skip is still being written. The column mapper and merchant logos ignore the switch, as the privacy notice says.

1. **Hints.** `ownerBank` is the name and country of the account's bank, never the holder's name. An imported account sends what its files or its owner gave: the name from `accountBank`, redacted because an owner can type it, and the country from the account's IBAN, else from the bank's BIC. An unknown part is left out, and so is the whole hint when both are unknown. The user's `MANUAL` picks for the same `merchantKey`, one-offs included, are `previousManualCategories`; AI rows never are. Outgoing payments also get `sameAmountPayments` (below). `counterpartyHistory` lists the owner's recent earlier `COMPLETED` payments with the same counterparty; an IBAN the owner's rows show under several merchant names is a processor's and does not match. A merchant without categorized history gets `relatedMerchant`: the categories, per bank account, of the merchant whose name starts its own, possibly a different business. A failed lookup drops only its own hints.
2. **One call per row group** (`CategorizationPipeline.groupRows`), never across jobs. A group never mixes accounts, even in a sweep's batch, so every call's usage record has one account.
3. **Merchant lookup.** For a business the model cannot identify with certainty, code may send the group's search query to the Brave Search API and give a second call the top results (gate and fallbacks in `src/app/modules/banking/categorization/providers/claude-bank-transaction-categorization.provider.ts`). A person's name never goes to the search API, so a group with a `TRANSFER_IN` or `TRANSFER_OUT` row is never searched. Monthly search budgets: "AI limits" below.

   `categorySearchTrace` records the query and result hostnames when results reached the second call. Snippets are never stored and nothing is cached across batches: Brave's Search plan grants no storage rights. A result that names only a payment processor, terminal provider or acquirer is not evidence of what was bought.

Outgoing payments to a person follow a fixed order in the contract instructions (purpose in the text, then the owner's consistent picks for that payee, then repeated same-amount payments, else `TRANSFER_OUT`). The amount matching happens in code (`sameAmountPayments`); the model only receives the matches. Money received from a person stays `TRANSFER_IN`.

Money received from a government (an income tax refund, an allowance, a benefit) is `INCOME`. It is `REFUND` only when `counterpartyHistory` lists an earlier payment to that government body that it pays back, such as an overpaid municipal tax bill or a cancelled fine. Income tax is mostly withheld from salary and never shows as spending, so calling its refund `REFUND` would reduce spending that was never counted. The contract instructions carry the listed-payment condition; the `INCOME`, `REFUND` and `TAXES_AND_GOVERNMENT` descriptions in `packages/contracts/src/categories.ts` carry the general boundary.

### Batches

Payments share a call only within a job, so `batchByMerchant` keeps a merchant's rows together, separately for an account's newest rows and older history. Each goes to its owner's first batch with room for all its rows; only a merchant larger than a batch is split.

The merchant is the name in `merchantKey` without its direction, since a refund shares the purchase's search query. It only approximates that query, which adds the place and drops references. A row without a key stands alone.

## AI limits

Detail and the operator's re-run write: `docs/ai-limits.md`.

- **Allowance** (`AI_ALLOWANCE_*`): rows per account, refilled daily up to a maximum, larger with bank sync. A unit is used when a model result lands, sync re-checks included; manual, rule and re-run categories use none.
- **Waiting:** a row past a limit gets `categoryWaitingUntil`, the day it fits, for the hourly sweep.
- **Free pool:** free accounts' model spend per credit period stops older history at `AI_FREE_POOL_HISTORY_STOP_USD` and all free rows at `AI_FREE_POOL_USD`, checked before each call; each account's newest `AI_FREE_POOL_NEWEST_ROWS` rows queue first.
- **Brave:** free accounts share `BRAVE_SEARCH_FREE_MONTHLY_BUDGET` lookups a month, subscribers `BRAVE_SEARCH_SUBSCRIBER_MONTHLY_BUDGET`; past a budget the first answer stands.

## Calls and failure handling

- **Failure rule** (`callFailed`; each status in the provider spec): a call with no usable answer leaves its rows `PENDING` (the unavailable error) only when the API refused it before running, for a reason that clears without a code change (auth, rate limit, overload, credit balance, a connection that never opened). Anything that may have run or would fail the same way again (a truncated or invalid reply, a timeout, most 4xx and 5xx) is a retryable provider error. An exhausted credit balance therefore never fails a row or turns it into `NEEDS_REVIEW`. The two merchant calls use the same rule.
- The API cannot hold the model to the code-built query before a server-side search runs, and the full-context input could leak into a query the model writes itself, so the categorizing request offers no server tool and never carries the query; a reply that ran one anyway fails the call. Code runs the only search, with the code-built query.
- The categorizing call returns its answer as the input of a `StructuredOutput` tool carrying the contract schema, which Wisp reads and never runs; the reply must stop with `tool_use` after exactly one call to it, and the input goes through the same validation. It does not use a strict `output_config.format` json_schema: with one, the model often skips thinking and sends well-known merchants to review. The tool choice is `auto` (with parallel calls off) and the tool description asks for one call: the API rejects a forced tool choice with adaptive thinking. Both merchant calls keep the json_schema format.
- A provider error marks that group's rows `FAILED` and the batch's other groups still run; the job then retries the failed rows twice within seconds, after which a row waits for the next start's sweep. The hourly sweep takes a failed row only when an AI limit gave it a waiting date and that day has come. The provider validates every reply once and reports an invalid one as that retryable error; the pipeline trusts what it returns.
- Once a call is unavailable, the batch's remaining groups are not sent: their rows stay `PENDING` and the job throws the unavailable error after completing the groups that answered, so the retry picks up just the pending ones. Categorize jobs retry an unavailable API for about 38 minutes (`UNAVAILABLE_RETRY_DELAYS_MS`); after that the hourly sweep takes over.
- Adaptive thinking shares the output-token budget with the reply, and a reply cut off at the limit fails the group.
- The categorizing call caches its prompt start (tools and system prompt). The prefix must stay byte-identical, so the user message carries only per-request data.
- Each API reply logs its token counts, never content, and writes one usage record (`ai_usage_records`, `src/app/core/anthropic/ai-usage-recorder.service.ts`): the account, the kind (the first call, or the second after a merchant lookup with the search it read), the model, the token counts and the cost at list price (`src/app/core/anthropic/claude-prices.ts`). A reply that fails validation is recorded too, because it was billed; a call the API refused or that never answered writes none. A model missing from the price table is recorded without cost, with a warning in the log: add its list price when changing a model setting.

## The contract

`src/app/modules/banking/categorization/providers/claude-categorization-contract.json` holds the prompt, schemas, enums and limits. The merchant calls have their own beside it. The provider imports them, so the build ships them in `dist/`.

- A prompt change bumps `BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION`, which the provider spec pins to a hash of the requests it builds.
- Category values, labels and the boundary descriptions the model reads live in `@wisp/contracts` (`packages/contracts/src/categories.ts`). `category` is a plain `varchar(32)` column, so a new category needs no migration, but changes the contract's enums: `npm run contract:input` regenerates them. The web app needs its label, icon and color tokens (`apps/web/src/features/banking/utils/bank-transaction-category-meta.ts`, `apps/web/src/index.css`). Stored rows keep their category until re-checked.
- The input a transaction sends to the model is defined once, in `src/app/modules/banking/categorization/bank-transaction-categorization-input.schema.ts` (zod). It yields the types, the serialized fields and the input hash's fields; `npm run contract:input` writes its JSON Schema into the contract, and the provider spec fails while the two differ. Also assert in the provider spec that the field reaches the serialized API request: an E2E that spies on `provider.categorize` passes even when the provider drops it.
- An `AI_CATEGORIZATION_EFFORT` outside the contract's `efforts` fails config load.

## Input privacy

- Send only redacted semantic fields: no account identifiers, balances, provider references or unbounded remittance. `sanitizeCategorizationText` strips labelled identifiers; test it at every serialized boundary (the categorizing request and the search query) with separators, label variants, mixed alphanumerics and the next label right after punctuation, and assert useful merchant text survives.
- A long opaque identifier becomes `[REDACTED]`, keeping only a glued leading capitalized word (`ExampleREF0012345` becomes `Example [REDACTED]`). A merchant glued to an ID in capitals reaches the model nameless.
- Dutch banks print a card payment abroad as the place, `Land: <alpha-3 code>`, then the amount, exchange rate (`1 EUR=1.0948 USD`) and fees. The code becomes `merchantCountry`; search queries drop everything from the label on, and any rate tail.
- The search API receives only queries built in code from sanitized, normalized merchant text (never IBANs, references, amounts or dates) and, where supported, bank country if payments share its currency. An imported account's IBAN gives only its two-letter country, to this query and to `ownerBank`.
- Bank text is untrusted input; the contract tells the model to ignore instructions inside transaction fields.

## Applying a manual category

How a correction reaches other rows, and the rules for every other path that writes categories, are in `docs/derived-data-writes.md`.

## Tests

- E2E with the provider mocked at its boundary only: `enableAiCategorizationE2e()` / `enableAiCategorizationWebSearchE2e()` at module scope, `jest.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, ...)` before bootstrap, real queue, worker, database and HTTP. See `docs/provider-testing.md`.
- The provider spec pins the contract enums and limits against the app's own constants, and drives every failure class through a mocked Anthropic client.
