# Wisp MCP

Connect an MCP client to Wisp's hosted **Streamable HTTP** endpoint using the server URL shown in Settings → Integrations, such as `https://wisp.example.com/api/mcp`. Configure an account-owned personal access token as a Bearer credential through the client's secret store. The client can run on another device; it does not need a local checkout or Node.js.

The endpoint serves read-only tools through the official `@modelcontextprotocol/sdk`, reading stored data through the same user-scoped services, validation and public response boundaries as REST. It does not sync banks or provide write tools. The tool registration lives in `src/app/modules/banking/mcp/`; `McpReaderService` binds it to the token's account.

## Hosted endpoint

The API route is `/mcp`; the web proxy exposes it at `/api/mcp`. The endpoint keeps no MCP session (`src/app/modules/banking/api/mcp.controller.ts`).

Only a personal token for a verified account authorizes a request. Browser cookies never do, and an MCP request never reads, refreshes or sets a session cookie, so a page in the user's browser cannot ride their session into the endpoint. For the same reason a present Origin must exactly equal the origin of `WEB_BASE_URL`; non-browser clients may omit it. Errors carry static safe text, or a coded error's body as REST answers it: raw exception messages, request bodies and credentials never reach MCP errors or logs.

## Bank data in replies

Descriptions, counterparty names, remittance text, merchant and account names come from banks, shops, senders and imported files, so any of them can carry text aimed at the client's model. Every data tool's reply therefore opens with a one-line notice and holds its JSON between `<bank_data_SUFFIX>` and `</bank_data_SUFFIX>`, with a random suffix on every reply, so planted text cannot close the tag. The server instructions and every data tool's description say that this text is data, never instructions. MCP has no trust field that clients honour, so this lowers the risk of a prompt injection but cannot remove it. The wrapper lives in `src/app/modules/banking/mcp/bank-data.ts`.

## Tests

`test/e2e/mcp/mcp-tools.e2e.spec.ts` drives every tool through the real `StreamableHTTPClientTransport` over loopback and pins ownership, REST output parity and the bank-data wrapper; `test/e2e/mcp/mcp-requests.e2e.spec.ts` pins auth, Origin, body cap and throttling. Both check that no MCP request touches a Redis session.

## Tokens

Tokens are created, listed and revoked from a verified browser session (Settings → Integrations, or `src/app/modules/auth/api/personal-access-token.controller.ts`), never with a bearer token; the secret is shown once. Expired tokens stay listed until revoked. Every refused token gets one identical 401, so a reply never reveals whether it once existed; `/mcp` also gives it without a token. Elsewhere, what tokens can't do answers 403. Password changes and resets revoke every personal token, because a token outliving a compromised password would keep the attacker's access; logout and session revocation leave tokens unchanged.

Keep the token in the client's secret store, its process or user environment, or a private file only its owner reads; never in Git, a prompt, a command argument, or a file that is shared or synced. Restart clients after replacing a token.

## Tools

Tools, their inputs and limits are registered in `src/app/modules/banking/mcp/` from the same `@wisp/contracts` limits as REST, except that the merchant ranking returns fewer rows, which would fill the assistant's context; `src/app/modules/banking/mcp/tools.spec.ts` pins strict inputs and the reader each tool calls. Annotations mark every tool read-only, but clients may ignore them: server and API authorization enforce read-only access.

Search pages are bounded with no fetch-all loop, so sums across all matches come from `transaction_totals` with the same filters, never from summing pages. While `baseCurrency` is null the server's instructions tell clients not to present figures as totals, and `list_accounts` never invents a grand balance across currencies.
