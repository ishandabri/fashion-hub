---
name: review-loop
description: Use for Fashion-hub feature changes, bug fixes, and refactors that need an approval-gated plan, implementation, code review, browser validation, and a bounded fix/review cycle.
---

# Fashion-hub review loop

Use this workflow when the user asks for a change and wants review before the
work is considered complete.

## Loop hardening

- Treat the workflow as a state machine: `discovery → plan → approved → implementation → review → fix → final review → complete`.
- Record the approved scope, affected files, verification commands, and current diff before implementation. Do not silently expand scope during a fix cycle.
- Approval is a hard gate. A plan, reviewer suggestion, or prior approval for a related task never authorizes implementation of a new scope.
- Every review must identify the exact current diff or running build it inspected. Any source, test, configuration, or generated-artifact change invalidates all previous review results; rerun the affected review.
- Reviewers are read-only. Only the implementer/main agent edits files. Never accept a reviewer edit as evidence that the implementation was verified.
- Every implementation review includes a dedicated, read-only security pass. Launch a separate `security_reviewer` agent and require it to read and apply the installed `security-audit` skill in guidance mode to the approved diff and the directly affected trust boundaries. This is a focused source review, not an automatic full-codebase audit: do not create audit artifacts, execute target-controlled code, probe live services, or expand beyond the approved scope unless a concrete cross-boundary risk requires user direction.
- The security reviewer must report only source-grounded findings with the affected principal/resource, trust boundary, evidence, severity, and smallest effective remediation. Treat deployment-dependent claims as `needs_validation`; do not assign them a severity or present hardening checklists as vulnerabilities.
- Classify every failed check as `introduced`, `pre-existing`, `environmental`, or `test-data/order dependent`. Fix introduced failures; document the others with command and evidence. Never report a skipped or timed-out check as passing.
- Browser validation must use the rebuilt/current running app and record viewport, route/flow, and observed result. For a local Compose stack, the focused Playwright flow running on the same host is the required functional browser evidence. Use a host-controlled browser review only when it can access that host and URL. A separate reviewer browser that cannot reach host-local `127.0.0.1` is an environmental limitation, not an application failure: retain and disclose it, but do not start a code-fix loop for it.
- A cycle is complete only after the fix is applied, the affected checks rerun, and code/browser reviews inspect the new state. Do not loop on preference-only findings.
- Stop after two fix/review cycles. Continue only for a newly introduced blocker or high-severity regression, and state why the exception is necessary. If the same blocker repeats twice, stop and ask for direction instead of mutating further.
- Completion requires: no blocker/high findings, valid medium findings resolved or explicitly accepted, relevant checks passing, skipped checks disclosed, and no unreviewed changes after the final review.

## Focused verification

- Start with the smallest check that exercises the changed behavior. Do not run the full test suite, all browser projects, or a production build merely because a change was made.
- Select checks from the changed surface: unit tests for isolated logic, a focused API test for an endpoint/service, a focused browser test for a UI flow, and a build/type check only when TypeScript, bundling, or production assets are affected.
- Broaden verification only when the change is cross-cutting, a focused check exposes shared impact, release/deployment is requested, or repository guidance explicitly requires it.
- Make browser tests deterministic: use focused test names/projects, stable fixtures or a scoped search for created records, and avoid relying on an item appearing in the first page of an infinite list.
- Record why each check was selected. If a broader check is intentionally not run, state that it was not needed for the approved scope rather than calling it skipped or passed.

1. Read `AGENTS.md`, `prd.md`, `steering.md`, `design.md`, and `ui-ux.md` before proposing behavior or UI changes.
2. Audit the relevant code paths without editing.
3. Present a concise plan containing scope, assumptions, affected files, risks, acceptance criteria, and exact verification commands.
4. Stop and wait for explicit user approval. Do not implement from an unapproved plan.
5. Before editing, capture the starting diff/status and confirm the implementation target is the approved scope.
6. After approval, use the `implementer` agent (or the main agent) to make the smallest complete change and run the focused checks selected for that change.
7. Ask the read-only `reviewer` agent to inspect the current diff against the approved plan and repository guidance. In parallel, ask a separate read-only `security_reviewer` agent to read and apply the installed `security-audit` skill in guidance mode for the current approved diff and affected trust boundaries.
8. Run the focused Playwright flow against the rebuilt local stack. Ask the read-only `browser_reviewer` agent for an independent visual review only when it has host-browser access or another URL it can reach. If it cannot access the local app, record that limitation alongside the passing Playwright evidence; never report the visual review as passed.
9. Triage code, security, and browser findings by severity. Fix concrete blocker, high, and valid medium findings. Do not fix speculative or preference-only findings. If requirements are ambiguous, pause for the user instead of guessing.
10. After every fix, rerun affected checks and invalidate prior review evidence for changed areas, including the focused security pass when the changed code could affect a reviewed boundary.
11. Run one final combined code, security, and browser review after fixes. Confirm the working diff contains no unreviewed changes and finish only when the completion criteria above hold.
12. Limit the workflow to two fix/review cycles unless a newly discovered blocker requires another cycle. Summarize remaining low-risk items instead of looping indefinitely.

Review reports must include severity, file/symbol or reproduction steps,
evidence, and the smallest suggested remediation. Reviewers do not edit files;
the implementer or main agent owns fixes.

Security reports must additionally name the lower-trust principal, intended
control, crossed boundary, and affected principal or resource. The
`security_reviewer` remains read-only and returns its report to the main agent;
it never edits implementation files or audit artifacts during this workflow.

For each report, include the inspected revision/diff identity, checks run, checks
skipped or blocked, and whether the finding is new since the previous cycle.
