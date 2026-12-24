# Open sign-up

Wisp is built for anyone at any bank and in any country Enable Banking covers, so sign-up is meant to be open: `POST /auth/signup` is public, with no invite list and no setting that closes it in the API's configuration. Each account sees only its own data, which is why every account-owned query is scoped to the user's account id. Proposals to close sign-up for good or add an invite gate reopen this decision.

Sign-up can still be closed for everyone. The operator's daily limit pauses it for the rest of the day once it is reached, and a limit of 0 keeps it closed (`apps/api/src/app/modules/auth/sign-up/sign-up-limits.service.ts`). Until launch, production's web entry refuses every sign-up (`ops/Caddyfile`).

While sign-up is open, a single request can still be refused. Disposable email addresses are turned away (`apps/api/src/app/modules/auth/sign-up/disposable-email.ts`), and each client address has request limits (`@Throttle` on `signup` in `apps/api/src/app/modules/auth/api/auth.controller.ts`, windows in `apps/api/src/app/core/rate-limit/rate-limit.module.ts`).
