---
name: review-loop
description: Use for Fashion-hub feature changes, bug fixes, and refactors that need an approval-gated plan, implementation, code review, browser validation, and a bounded fix/review cycle.
---

# Fashion-hub review loop

Use this workflow when the user asks for a change and wants review before the
work is considered complete.

1. Read `AGENTS.md`, `prd.md`, `steering.md`, `design.md`, and `ui-ux.md` before proposing behavior or UI changes.
2. Audit the relevant code paths without editing.
3. Present a concise plan containing scope, assumptions, affected files, risks, acceptance criteria, and exact verification commands.
4. Stop and wait for explicit user approval. Do not implement from an unapproved plan.
5. After approval, use the `implementer` agent (or the main agent) to make the smallest complete change and run relevant checks.
6. Ask the read-only `reviewer` agent to inspect the diff against the approved plan and repository guidance.
7. Ask the read-only `browser_reviewer` agent to inspect the affected running flow when browser tooling and the app are available.
8. Triage findings. Fix concrete blocker, high, and valid medium findings. Do not fix speculative or preference-only findings. If requirements are ambiguous, pause for the user instead of guessing.
9. Re-run relevant verification after each fix.
10. Run one final combined code and browser review after fixes. Finish when no blocker or high findings remain, relevant checks pass, and changed UI behavior has browser evidence when applicable.
11. Limit the workflow to two fix/review cycles unless a newly discovered blocker requires another cycle. Summarize remaining low-risk items instead of looping indefinitely.

Review reports must include severity, file/symbol or reproduction steps,
evidence, and the smallest suggested remediation. Reviewers do not edit files;
the implementer or main agent owns fixes.
