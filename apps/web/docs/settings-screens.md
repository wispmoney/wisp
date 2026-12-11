# Settings screens

Patterns the Settings screens share. General code rules are in `docs/frontend-conventions.md`.

## The dialog and its addresses

Settings is a dialog over a page, not a route of its own (`src/features/settings/utils/settings-address.ts`). A `/settings/<section>` address redirects to the page underneath with `?settings=<section>`, masked so the address bar still shows `/settings/<section>`. That page is the one the owner was on, or Home after a fresh load or a page outside the app (Privacy, Terms, the email-change confirmation).

- Opening adds a history entry, so Back closes Settings; switching sections replaces it. Close steps back, or after a fresh arrival replaces the address, so no Settings entry is left behind.
- Links to a section stay plain `<Link to='/settings/<section>'>`. Section content is keyed by the registry in `src/features/settings/sections.ts`; the route files only make the addresses exist.

## Search

`SETTING_SEARCH_INDEX` in `src/features/settings/sections.ts` lists each setting's name, section and anchor: the id of its row, or of its group or group heading, which washes the whole group. A new setting row adds its entry and puts the id on its row.

## Forms inside Settings

A form with fields or steps replaces its section's content, under Back and a breadcrumb, instead of opening a dialog in the dialog: `useSettingsForm().open({title, content}, event.currentTarget)`, and the form's Cancel and success call `close()`. `src/features/settings/components/name-change-form.tsx` is the pattern. The section stays mounted underneath, so Back returns focus to its row; `close()` closes only the form that called it, so a save finishing after Back leaves a newer form open.

## Confirmations over Settings

A yes/no confirmation stays a small dialog and opens over Settings; Escape and Cancel close only it. `src/features/settings/components/session/confirm-action-dialog.tsx` is the pattern.

## Lists

The pattern is in `src/features/settings/components/settings-group.tsx` and the access-token settings. Keep the create dialog's one instance outside the empty state so it survives the list refetch, and return focus to whichever create button exists after close. Repeated row buttons get an accessible name that includes the item (`Revoke <name>`).

## Secrets shown once

Pattern in `src/features/settings/components/access-tokens/create-token-dialog.tsx`:

- Copy sits inside the field's border, never positioned over the text, which would hide part of the secret.
- Reset dialog state on each opening: the opener gives the dialog a new `key` (`src/features/settings/components/access-tokens/integrations-settings.tsx`). Never reset in a delayed close timeout; a timer that fires after a quick reopen wipes the fresh form.
- Do not cap the dialog body height or give inner blocks their own scroll: nested scroll regions show double scrollbars once content grows. If the dialog must scroll, scroll it once as a whole.

## Connecting an AI tool

`src/features/settings/components/access-tokens/mcp-connection-settings.tsx`. Its logo tiles are Simple Icons (CC0), in `src/assets/icons/ai-tools/`.
