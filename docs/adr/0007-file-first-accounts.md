# Accounts start with file import, and bank sync is a permission per account

A new account imports statement files, and can connect banks only when it has bank sync (`accounts.bankSyncEnabled`). The free tier doesn't include bank sync, so an app that assumes it would send new users to a bank connection they can't use. The permission sits on the account because accounts that had bank sync before this decision keep it while new ones start without it.

## Considered options

- Only the server-wide switch, `BANKING_INTEGRATION_ENABLED`. It turns bank sync on or off for everyone, so it can't keep it for some accounts and leave it out for others.

## Consequences

- Taking bank sync away ends the account's bank access and keeps all its data (`apps/api/src/app/modules/banking/connections/bank-sync-capability.service.ts`).
- The API refuses to start when new accounts would get neither bank sync nor file import.
