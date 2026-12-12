# Settings screens

Patterns the Settings screens share. General code rules are in `docs/frontend-conventions.md`.

## The dialog and its addresses

Settings is a dialog over a page, not a route of its own (`src/features/settings/utils/settings-address.ts`). A `/settings/<section>` address redirects to the page underneath with `?settings=<section>`, masked so the address bar still shows `/settings/<section>`. That page is the one the owner was on, or Home after a fresh load or a page outside the app (Privacy, Terms, the email-change confirmation).

- Opening adds a history entry, so Back closes Settings; switching sections replaces it. Close steps back, or after a fresh arrival replaces the address, so no Settings entry is left behind.
- Links to a section stay plain `<Link to='/settings/<section>'>`. Section content is keyed by the registry in `src/features/settings/sections.ts`; the route files only make the addresses exist.

## Forms inside Settings

A form with fields or steps replaces its section's content, its title the section's after Back, instead of opening a dialog in the dialog: `useSettingsForm().open({title, content}, event.currentTarget)`, and the form's Cancel and success call `close()`. `src/features/settings/components/name-change-form.tsx` is the pattern. The section stays mounted underneath, so Back returns focus to its row; `close()` closes only the form that called it, so a save finishing after Back leaves a newer form open.

## Confirmations over Settings

A yes/no confirmation stays a small dialog and opens over Settings; Escape and Cancel close only it. `src/features/settings/components/session/confirm-action-dialog.tsx` is the pattern.

A form whose request returns something shown only once (backup codes, a new token) calls `hold` while it runs, so leaving cannot drop the result unseen.

## Lists

Lists are rows in the transaction-row shape under a `PropertyGroup` heading line; `src/features/settings/components/session/session-card.tsx` is the pattern. A create action sits in the heading line, so it exists whether or not the list is empty. Repeated row buttons get an accessible name that includes the item (`Revoke <name>`).

Only the list scrolls: `ScrollingGroup` and `PinnedSettings` (`src/features/settings/components/pinned-settings.tsx`) pin the rest.

## Loading

Headings, descriptions and actions show at once. Rows use `ListBones` (`src/features/settings/components/list-bones.tsx`), as many as the list last had on this device. One never loaded there holds its empty message's line.

## Secrets shown once

Pattern in `src/features/settings/components/access-tokens/create-token-form.tsx`:

- Copy sits inside the field's border, never positioned over the text, which would hide part of the secret.
- The secret lives only in the form's state, never in a query or mutation cache: each opening mounts a fresh form, and closing it drops the secret.
- Do not give inner blocks their own scroll: nested scroll regions show double scrollbars once content grows.

## Connecting an AI tool

`src/features/settings/components/access-tokens/mcp-connection-settings.tsx`. Its logo tiles are Simple Icons (CC0), in `src/assets/icons/ai-tools/`.
