# Errors

How the API refuses a request, and what an error report from the API or the web app may carry. The error body is `ErrorResponse` in `packages/contracts/src/errors.ts`; `src/app/core/errors/wisp-exception.filter.ts` writes it.

## Throwing a refusal

- Controllers, guards and pipes may throw Nest's HTTP exceptions. Everywhere else a refusal is a `WispError` with a contract code: a family built with `WispError.family` from the code's messages in `packages/contracts`, or a subclass when the code carries details, such as `BankImportRefusalError`. Lint refuses an HTTP exception anywhere else, with no file exempt.
- A custom error class becomes a Wisp error when its message can reach a client: it extends `WispError` with a contract code and that code's wording, as `AccountHistoryWriteBusyError` does. A class whose message never leaves the API stays a plain `Error` subclass, such as a provider client's failure, a parser's signal or `UploadWaitEnded`, and the code that catches it throws the Wisp error the client sees. That keeps provider and parser text out of answers. `ToolReadError` only carries a Wisp error's body to an AI tool, so it stays a plain `Error`.
- A check that only a malformed call fails, such as a period that starts after `asOf` or a range too long, answers `invalidRequest` with the field and the rule, for whoever wrote the call. A situation a person can meet in the app gets its own code and plain wording (`docs/wording.md`, "API errors: two audiences").
- A file that exists to define errors is named `*.error.ts`, and the error classes in it end in `Error`. An exception filter is named `*.filter.ts`.
- Statuses are part of the contract: a code's doc comment in `packages/contracts` names its status, and changing a status changes what clients do. The web reads every 429 as the general rate limit (`docs/request-limits.md`, "The 429 body").
- A 5xx error that reaches the exception filters goes to error tracking (Error reports below). A `WispError` answers its code's fixed wording. Any other error is answered without a contract code: an unexpected one is a bare 500.

## Error reports

- A report from the API or the web app carries an error's type, its `code` and its stack's files, functions and lines, never its message. A message can quote bank data: PostgreSQL, `JSON.parse` and the JavaScript engine all repeat the value they couldn't use. No check can tell which messages do, so none is sent, a cause's included. The API's own log has the whole of an unexpected error, except on an MCP request, whose messages stay out of the log too (`docs/mcp.md`). A refusal isn't logged: its `code` gives its wording. A cause is reported without its code.
- An error's `name` and `code` are therefore fixed names, never text built from data. Give a plain `Error` that needs telling apart in a report its own `code`. A `code` that isn't one word is left out, since Enable Banking's can be free text.
- The report's title is the code and a place, because Bugsink groups errors by type and title: without them, every `TypeError` would be one issue. The API's place is the nearest Wisp function on the stack. The web app's is the route template, since its function and file names change with each build.
- `src/app/core/error-tracking/error-event-scrub.ts` and the web app's `apps/web/src/utils/error-event-scrub.ts` build the report from a list of what may be sent, so a new field stays out until it is added there.
