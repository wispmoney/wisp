# Settings screens

Patterns the Settings screens share. General code rules are in `docs/frontend-conventions.md`.

## Lists

Pattern in `src/features/settings/components/settings-group.tsx` and the access-token settings:

- A group's create action sits beside its heading (`SettingsGroup action`) from `md`; phones close the list with a `create` row. An empty list's empty state carries the only create button. Keep one dialog instance outside the empty state so it survives the list refetch, and return focus to whichever create button exists after close. Access-token creation uses the primary button in either state.
- Session and token rows: icon, truncated name, one muted line: a session's status and location or a token's last use and expiry (`Expired` in destructive). This device lists first.
- A row opens its details from `src/features/settings/components/detail-sheet.tsx`: name and status beside a 40px tile, label rows, one outline destructive footer button. Another session logs out at once; a token confirms first.
- Dates use `src/features/settings/utils/format-settings-date.ts`; token last use: today, yesterday, a date.
- Repeated row buttons get an accessible name that includes the item (`Revoke <name>`).

## Secrets shown once

Pattern in `src/features/settings/components/access-tokens/create-token-dialog.tsx`:

- One-line read-only monospace input that selects all on focus, `text-ellipsis`, with Copy joined inside the field's border behind a `border-l` divider. A button positioned over the text hides part of the secret.
- No focus ring on the field wrapper (`focus-within`); it fires when the inner Copy button is clicked. The Copy button keeps its own focus-visible outline.
- Copy shows `Copied` for about 2 s, then reverts; clear the timer on unmount.
- Reset dialog state on each opening: the opener gives the dialog a new `key` (`src/features/settings/components/access-tokens/integrations-settings.tsx`). Never reset in a delayed close timeout; a timer that fires after a quick reopen wipes the fresh form.
- Do not cap the dialog body height or give inner blocks their own scroll: nested scroll regions show double scrollbars once content grows. If the dialog must scroll, scroll it once as a whole.
- Credentials get an expiry choice at creation (`TOKEN_LIFETIMES`: 30 days, 90 days, 1 year, No expiration). Expired tokens stay listed until revoked.

## Connecting an AI tool

`src/features/settings/components/access-tokens/mcp-connection-settings.tsx`, closed by default: monochrome logo tiles (Simple Icons, CC0, in `src/assets/icons/ai-tools/`) for the most used AI tools taking a token, then `Other tool`. The token lives in `WISP_TOKEN` (shell profile or Windows user environment) or VS Code's secret storage. With no tokens yet, step 1 points to the empty state's Create token instead of repeating it.
