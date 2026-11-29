# Issue tracker: Linear

Issues and specs for this repo live in the Linear project named **Wisp**. GitHub Issues are disabled. Use the Linear MCP tools for every operation; they accept issue identifiers, project names and "me" directly.

## Conventions

- **Team**: new issues go to the team that owns the Wisp project. Look it up with `list_projects` (query "Wisp", field `teams`) rather than hard-coding it.
- **Read an issue**: the issue, then its comments for the discussion.
- **Blocking**: an issue is unblocked when every blocker is Done or Canceled.
- **Close**: comment with the explanation, then set `state` to `Done`, or `Canceled` for won't-fix.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## When a skill says "publish to the issue tracker"

Create a Linear issue in the Wisp project.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is one parent issue; its sub-issues are the tickets.

- **Map**: an issue labelled `wayfinder:map` holding the Notes / Decisions-so-far / Fog body. Create the `wayfinder:*` labels with `save_issue_label` on first use.
- **Child ticket**: a sub-issue of the map, labelled `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`).
- **Frontier query**: `list_issues` with `parentId` set to the map, open states only; drop issues with an open blocker or an assignee; first in map order wins.
- **Claim**: `save_issue` with `assignee: "me"`, the session's first write.
- **Resolve**: comment the answer, set `state` to `Done`, then append a pointer (gist and identifier) to the map's Decisions-so-far with a `patch` edit.
