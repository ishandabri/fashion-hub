# Fashion-hub review loop example

This is the project-local pattern for using Codex in VS Code. It is a guide,
not an instruction to change the application automatically.

## Start a task

In a Codex chat attached to this repository, write:

```text
Use the review-loop skill for this change:

Add an Entries-page empty state when there are no sales or expense records for
the selected business date. Keep the existing three-page navigation. Do not
edit until I approve the plan.
```

Codex should inspect the repository guidance and code, then return a plan. Check
the scope, affected files, acceptance criteria, and verification commands. Reply
with an explicit approval, for example:

```text
Approved. Implement exactly this plan. Do not expand the scope.
```

## What happens after approval

The expected sequence is:

1. `implementer` makes the smallest change and runs relevant checks.
2. `reviewer` performs a read-only code and requirements review.
3. `browser_reviewer` checks the changed flow on mobile and desktop when the app
   is running.
4. The main agent fixes valid findings and reruns checks.
5. Both reviewers run once more. The loop stops when the acceptance criteria,
   checks, and browser evidence are satisfied.

## Review finding format

Useful findings look like this:

```text
HIGH — frontend/src/features/entries.tsx:142
The empty state is rendered only after a successful fetch, but the error branch
can leave the previous date's records visible after changing dates. Reproduce:
open 2026-11-28, change to 2026-11-29 while the second request is delayed.
Expected: loading state, then the new date. Actual: stale records remain.
Suggested fix: clear or key the displayed result when the selected date changes.
```

Avoid style-only comments and unsupported speculation. If there are no blocking
issues, the reviewer should end with `No blocking findings`.

## Useful direct prompts

Start only the planning phase:

```text
Use review-loop. Audit this request and propose a plan only; pause for approval:
[request]
```

Ask for a focused review after implementation:

```text
Spawn the read-only reviewer and browser_reviewer. Review only the approved
change, run relevant checks, and return concrete findings with evidence. Do not
edit files.
```

If a reviewer reports a finding:

```text
Fix the valid finding(s) from the last review, keep the approved scope, rerun
the relevant checks, then repeat the review once.
```

The project agents are in `.codex/agents/`; the reusable workflow is in
`.agents/skills/review-loop/SKILL.md`, and repository guidance is in
`AGENTS.md`.
