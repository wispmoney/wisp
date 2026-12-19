# Issue tracker: Linear

Issues and specs live in the Linear project **Wisp**; GitHub Issues are disabled. Use the Linear MCP tools, which accept issue identifiers, project names and "me".

## Conventions

- **Team**: new issues go to the team owning the Wisp project (`list_projects`, query "Wisp", field `teams`).
- **Read an issue**: the issue, then its comments.
- **Blocking**: an issue is unblocked when every blocker is Done or Canceled.
- **Start**: before any code change, assign to "me", set `state` to `In Progress`, and branch as `wisp-<number>-` plus two to five words naming the change (`wisp-123-add-csv-export`).
- **Link a PR**: `Fixes <ID>` in the PR body, one per issue, lets Linear move it to In Review, then Done on merge.
- **Close without a PR**: comment why, then set `state` to `Done`, or `Canceled` for won't-fix.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## When a skill says "publish to the issue tracker"

Create a Linear issue in the Wisp project.

## When a skill says "fetch the relevant ticket"

See **Read an issue**.

## Wayfinding operations

Used by `/wayfinder`. The **map** is one parent issue; its sub-issues are the tickets.

- **Map**: an issue labelled `wayfinder:map` holding the Notes / Decisions-so-far / Fog body. Create the `wayfinder:*` labels with `save_issue_label` on first use.
- **Child ticket**: a sub-issue of the map, labelled `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`).
- **Frontier query**: `list_issues` with `parentId` set to the map, open states only; drop issues with an open blocker or an assignee; first in map order wins.
- **Claim**: **Start** above, as the session's first write.
- **Resolve**: comment the answer, set `state` to `Done`, then append a pointer (gist and identifier) to the map's Decisions-so-far with a `patch` edit.
