# Errors

How the API refuses a request. The error body is `ErrorResponse` in `packages/contracts/src/errors.ts`; `src/app/core/errors/wisp-exception.filter.ts` writes it.

## Throwing a refusal

- Controllers, guards and pipes may throw Nest's HTTP exceptions. Everywhere else a refusal is a `WispError` with a contract code: a family built with `WispError.family` from the code's messages in `packages/contracts`, or a subclass when the code carries details, such as `BankImportRefusalError`. Lint refuses an HTTP exception anywhere else, with no file exempt.
- A custom error class becomes a Wisp error when its message can reach a client: it extends `WispError` with a contract code and that code's wording, as `AccountHistoryWriteBusyError` does. A class whose message never leaves the API stays a plain `Error` subclass, such as a provider client's failure, a parser's signal or `UploadWaitEnded`, and the code that catches it throws the Wisp error the client sees. That keeps provider and parser text out of answers. `ToolReadError` only carries a Wisp error's body to an AI tool, so it stays a plain `Error`.
- A check that only a malformed call fails, such as a period that starts after `asOf` or a range too long, answers `invalidRequest` with the field and the rule, for whoever wrote the call. A situation a person can meet in the app gets its own code and plain wording (`docs/wording.md`, "API errors: two audiences").
- A file that exists to define errors is named `*.error.ts`, and the error classes in it end in `Error`. An exception filter is named `*.filter.ts`.
- Statuses are part of the contract: a code's doc comment in `packages/contracts` names its status, and changing a status changes what clients do. The web reads every 429 as the general rate limit (`docs/request-limits.md`, "The 429 body").
- Every 5xx goes to error tracking. A `WispError` answers its code's fixed wording. Nest answers any other error, without a code: an unexpected one is a bare 500.
