# Settings screens

Patterns the Settings screens share. General code rules are in `docs/frontend-conventions.md`.

## Lists

The pattern is in `src/features/settings/components/settings-group.tsx` and the access-token settings. Keep the create dialog's one instance outside the empty state so it survives the list refetch, and return focus to whichever create button exists after close. Repeated row buttons get an accessible name that includes the item (`Revoke <name>`).

## Secrets shown once

Pattern in `src/features/settings/components/access-tokens/create-token-dialog.tsx`:

- Copy sits inside the field's border, never positioned over the text, which would hide part of the secret.
- Reset dialog state on each opening: the opener gives the dialog a new `key` (`src/features/settings/components/access-tokens/integrations-settings.tsx`). Never reset in a delayed close timeout; a timer that fires after a quick reopen wipes the fresh form.
- Do not cap the dialog body height or give inner blocks their own scroll: nested scroll regions show double scrollbars once content grows. If the dialog must scroll, scroll it once as a whole.

## Connecting an AI tool

`src/features/settings/components/access-tokens/mcp-connection-settings.tsx`. Its logo tiles are Simple Icons (CC0), in `src/assets/icons/ai-tools/`.
