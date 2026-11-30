# Wisp MCP

Connect an MCP client to Wisp's hosted **Streamable HTTP** endpoint using the server URL shown in Settings → Integrations, such as `https://wisp.example.com/api/mcp`. Configure an account-owned personal access token as a Bearer credential through the client's secret store. The client can run on another device; it does not need a local checkout or Node.js. The server introduces itself as `wisp`.

The endpoint serves read-only tools through the official `@modelcontextprotocol/sdk`. It reads stored data directly through the same user-scoped services, validation and public response boundaries as REST. It does not sync banks or provide write tools. The tool registration lives in `src/app/modules/banking/mcp/`; `McpReaderService` binds it to the token's account.

## Hosted endpoint

The API route is `/mcp`; the web proxy exposes it at `/api/mcp`. Each POST uses a fresh stateless server and transport. There is no MCP session ID or session registry. Authenticated GET and DELETE return 405 with `Allow: POST`.

Every routed request requires a valid personal token for a verified account. Missing, malformed, revoked and expired credentials return 401 with `WWW-Authenticate: Bearer`; a token of an unverified user returns 403. Browser cookies do not authorize requests and do not cause session reads, last-seen updates, TTL refreshes or `Set-Cookie` responses, including on refused requests. Token usage updates `lastUsedAt` with the same one-minute write allowance as REST.

Non-browser requests may omit Origin. A present Origin must exactly equal the origin of `WEB_BASE_URL`; null, malformed and other origins return 403, including preflight and unsupported methods. These boundaries match Express's pathname for both ordinary and absolute-form HTTP targets. Requests use the existing Nest throttler (300 requests per minute for browsing in production) and a 100 KiB body cap in both the JSON parser and SDK fallback reader. Parser and service errors use static safe text; raw exception messages, request bodies and credentials are not copied to MCP errors or logs. Like REST's exception filter, a read that fails with anything other than an HTTP exception is logged server-side, with only the error name and stack frames.

## Bank data in replies

Descriptions, counterparty names, remittance text, merchant and account names come from banks, shops, senders and imported files, so any of them can carry text aimed at the client's model. Every data tool's reply therefore opens with a one-line notice and holds its JSON between `<bank_data_SUFFIX>` and `</bank_data_SUFFIX>`, with a random 16-hex-digit suffix on every reply, so planted text cannot close the tag. The JSON between the tags equals the REST response. `list_categories` returns Wisp's fixed category text without the wrapper. The server instructions and every data tool's description say that this text is data, never instructions. MCP has no trust field that clients honour, so this lowers the risk of a prompt injection but cannot remove it. The wrapper lives in `src/app/modules/banking/mcp/bank-data.ts`.

## Tests

`test/e2e/mcp/mcp.e2e.spec.ts` drives every tool through the real `StreamableHTTPClientTransport` over loopback and pins ownership, REST output parity, the bank-data wrapper, auth, Origin, body cap, throttling and Redis session isolation.

## Tokens

Use a verified Wisp browser session to manage tokens:

- `POST /api/personal-access-tokens` with `{"name":"MCP client","expiresInDays":90}` creates a read-scoped token and returns metadata plus the token once; tokens start with `wisp_pat_`, and the API refuses any other prefix. `expiresInDays` is 30, 90 or 365, or `null` for a token that never expires; it defaults to 90.
- `GET /api/personal-access-tokens` returns metadata without secrets.
- `DELETE /api/personal-access-tokens/:id` revokes a token and returns 204.

Token management requires a session, not a bearer token. Creation and revocation also require the configured web Origin. Expired tokens are refused with 401 and stay listed until revoked. Password changes and resets revoke every personal token; deleting an account deletes its tokens. Logout and session revocation, including logging out all other sessions, leave tokens unchanged. Keep the returned token in the client's secret store, its process or Windows user environment, or a private file only its owner reads, such as a shell profile; never in Git, a prompt, a command argument, or a file that is shared or synced. Revoke unused tokens and restart clients after replacing a token.

## Tools

Tools, their inputs and limits are registered in `src/app/modules/banking/mcp/` from the same `@wisp/contracts` limits as REST; `src/app/modules/banking/mcp/tools.spec.ts` pins strict inputs and the reader each tool calls. Every data tool uses only the token's account and returns the REST response as compact JSON, money as decimal strings. Annotations mark every tool read-only, but server and API authorization, not annotations, enforce read-only access.

`asOf` defaults to the date in the token user's time zone (`accounts.timeZone`) at each call, also where the REST DTO requires it. Search pages are bounded with no fetch-all loop: sums across all matches come from `transaction_totals` with the same filters, never from summing pages. While `baseCurrency` is null the server's instructions tell clients not to present figures as totals, and `list_accounts` never invents a grand balance across currencies.
