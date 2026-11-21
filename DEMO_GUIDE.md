# ProductFlow AI — End-to-End Demo Guide

This guide provides reproducible sample data and a narrated walkthrough for demonstrating ProductFlow AI on a real Jira issue. The demo scenario ends with the issue transitioning to **READY FOR DEVELOPMENT**.

## Demo Environment

- Jira site: `https://codegeist2025sandip.atlassian.net/`
- Demo issue: create a test issue in a demo project and replace `PFLOW-###` below
- Target workflow status: `READY FOR DEVELOPMENT`
- Required app: ProductFlow AI installed in the demo Jira site
- Recommended role: Jira administrator or demo facilitator with transition and app permissions

## Demo Scenario: Smart Release-Readiness Reminder

### Customer Need

Enterprise Jira customers lose visibility when a release is approaching and owner sign-off is incomplete. The support and delivery teams currently use spreadsheets and manual Slack reminders. This is inconsistent and difficult to audit.

### Proposed Feature

Add a **release-readiness panel** to Jira issues that:

- Summarizes missing release tasks
- Highlights overdue or unassigned items
- Suggests the next required action
- Sends a reminder to the issue assignee once a day
- Records reminder and approval activity for audit purposes

### Demo Constraints

- Keep the demo within the existing Jira issue workflow.
- Do not introduce external services or custom infrastructure.
- Use Jira-native fields and comments where possible.
- Confluence evidence is optional and should be skipped silently if unavailable.
- The prototype must contain only approved Forge UI component types.

## Sample Customer Notes

Use the following notes in the Requirement tab:

```text
Customers need an easier way to know whether a Jira issue is ready for release.

Currently, release managers search manually, check spreadsheets, and send reminders
through Slack. This means some issues miss the launch even when they already have
an assignee. Stakeholders want a clear summary on the Jira issue rather than another
dashboard.

Must have:
- One place to see the release checklist status
- Missing items grouped as blockers and warnings
- Assignment of each checklist item to a Jira user
- A reminder that appears in the activity timeline
- A one-time or daily reminder option
- Clear labels for overdue, complete, and not started

Nice to have:
- Suggested next action
- Summary suitable for posting in a Jira comment
- Links back to the source Jira issues

Constraints:
- The feature must work inside Jira
- It should not require users to install a separate tool
- Permission-sensitive details must not be exposed
- Large issue lists should be paginated
- Each release reminder should be auditable

Success metrics:
- 30% fewer missed release items
- 50% faster release-readiness review
- Zero unapproved status changes
```

## Seeded Jira Evidence Fixture

Use these issue summaries when Jira discovery is unavailable or for a predictable demo:

```json
[
  {
    "key": "REL-101",
    "summary": "Add release checklist to delivery issues",
    "description": "Teams need a Jira-native checklist showing blockers, overdue items, and pending owners.",
    "status": "DONE"
  },
  {
    "key": "REL-118",
    "summary": "Send overdue task reminders",
    "description": "Send an auditable reminder to the assignee when a release task is overdue.",
    "status": "IN REVIEW"
  },
  {
    "key": "SUP-204",
    "summary": "Release status summary in issue detail",
    "description": "Expose a concise release status summary in the Jira issue detail experience.",
    "status": "IN PROGRESS"
  }
]
```

## Seeded Confluence Evidence Fixture

Use this optional fixture in the Product Context tab:

```json
[
  {
    "title": "Release Management Standard",
    "excerpt": "A release is ready only when all blockers are resolved, accountable owners are assigned, and the delivery lead has approved the checklist.",
    "url": "https://codegeist2025sandip.atlassian.net/wiki/spaces/REL/pages/release-standard"
  },
  {
    "title": "Jira Automation Guidelines",
    "excerpt": "Automations should be auditable, avoid changing issue status automatically, and notify the responsible user directly.",
    "url": "https://codegeist2025sandip.atlassian.net/wiki/spaces/REL/pages/automation-guidelines"
  }
]
```

## Demo Prompts

### 1. Requirement Tab

**Prompt:**

```text
Extract a structured requirement from the sample customer notes. Include a concise
problem statement, goals, explicit functional requirements, non-functional
requirements, constraints, and success metrics. Keep all output grounded in the
provided notes. Do not invent integrations or implementation details.
```

**Narration:**

> ProductFlow turns unstructured customer notes into an immutable, reviewable requirement version. A new extraction creates a new version, so earlier approvals cannot be silently changed.

### 2. Product Context Tab

**Prompt:**

```text
Search existing Jira issues and optional Confluence content for evidence related to
release readiness, Jira-native summaries, reminders, and accountable owners.
Recommend reuse, configure, extend, or new. Explain the recommendation and cite
only the evidence supplied by Jira or Confluence.
```

**Narration:**

> ProductFlow checks product context before proposing a solution. Jira and Confluence evidence is saved with the workflow, and Confluence discovery can be skipped when not configured.

### 3. Solution Tab

**Prompt:**

```text
Design a Jira-native solution for the release-readiness reminder feature. Keep it
implementation-agnostic and use existing Jira issue fields and comments. Describe
main components, user flow, edge cases, permissions, data behavior, and acceptance
criteria. Do not provide executable code.
```

**Narration:**

> The solution tab creates a versioned implementation direction. It includes a constrained prototype that can only use safe, approved Forge UI components.

### 4. Validation Tab

**Prompt:**

```text
Review the current requirement and solution versions and record approval only if
requirements, constraints, permissions, and edge cases are covered. If feedback is
needed, identify the exact item that requires correction.
```

**Narration:**

> Approval is bound to the exact requirement and solution versions. If either version changes afterward, the previous approval becomes invalid through drift detection.

### 5. Mockup/UI Tab

**Prompt:**

```text
Generate a concise Jira-native mockup for the release-readiness panel. Use only
safe UI component types and HTTPS-hosted images. Show summary status, blocker and
warning groups, assignee, next action, and reminder controls. Do not use HTML,
JavaScript, or unsafe links.
```

**Narration:**

> ProductFlow can generate a mockup only after matching solution validation is approved. The mockup is an immutable version and receives a separate approval.

### 6. Development Ready Tab

**Prompt:**

```text
Generate a developer handoff for the current approved requirement, solution, and
mockup. Include scope, user story, acceptance criteria, Jira-native implementation
notes, risks, dependencies, validation checklist, and an unambiguous definition of
done.
```

**Narration:**

> The final handoff is available only when the current requirement, solution, and mockup all have matching approvals. ProductFlow posts a Jira comment and attempts the single safe transition to READY FOR DEVELOPMENT.

## End-to-End Demo Script

### Preparation

1. Open `https://codegeist2025sandip.atlassian.net/`.
2. Create or select a visible demo issue.
3. Confirm the issue has a TODO-to-READY-FOR-DEVELOPMENT transition path.
4. Open the issue and confirm the ProductFlow issue panel is visible.
5. Open the large ProductFlow modal.

### Step 1 — Requirement

1. Paste the sample customer notes.
2. Click **Extract Requirement**.
3. Review the problem, goals, requirements, constraints, and success metrics.
4. Save or confirm the generated immutable requirement version.

**Say:**

> We begin with raw customer feedback. ProductFlow converts it into a structured requirement and preserves that version instead of overwriting it.

### Step 2 — Product Context

1. Run Jira discovery using the demo issue project or JQL.
2. Review related Jira issues.
3. Paste or load the Confluence fixture if Confluence is available.
4. Save the evidence.
5. Request an approach recommendation.

**Say:**

> Before building, ProductFlow checks prior work and available product knowledge. The recommendation is grounded in evidence and can be `reuse`, `configure`, `extend`, or `new`.

### Step 3 — Solution

1. Generate the solution.
2. Review the main components and acceptance criteria.
3. Generate the constrained prototype.
4. Confirm that it renders as native Forge UI.

**Say:**

> The solution is a versioned design, not a disposable chat response. The prototype is constrained for security and rendered only with approved Forge components.

### Step 4 — Validation

1. Review the requirement and solution versions side by side.
2. Record an approval with reviewer feedback.
3. Demonstrate that the approval references the exact versions.
4. Optionally change the solution and show that drift invalidates the old approval.

**Say:**

> Approval is explicit and traceable. No one can accidentally approve an old requirement and apply that approval to a newer solution.

### Step 5 — Mockup/UI

1. Generate the mockup from the approved solution.
2. Review the release-readiness summary and controls.
3. Approve the mockup.

**Say:**

> Mockups follow the same versioning and approval rules. This adds a visual validation gate before development handoff.

### Step 6 — Development Ready

1. Open Development Ready.
2. Confirm the completeness gate is satisfied.
3. Generate the handoff.
4. Confirm the Rovo banner reads **“Use Rovo to build the feature”**.
5. Post the Jira comment or field update.
6. Execute the transition to `READY FOR DEVELOPMENT`.

**Say:**

> Development-ready means all required versions and approvals are complete and still match. ProductFlow creates the handoff, adds it to Jira, and makes only an explicitly matched Jira transition.

## Real-Issue Completion Checklist

Before the final transition:

- [ ] The Jira issue key is documented in the demo notes
- [ ] Requirement extraction saved successfully
- [ ] Jira evidence was discovered or the fixture was loaded
- [ ] Confluence evidence was loaded or the service was confirmed unavailable
- [ ] Solution and prototype both saved successfully
- [ ] Requirement and solution approval is valid
- [ ] Mockup was generated and approved
- [ ] Mockup approval is still valid
- [ ] Handoff was generated and posted to Jira
- [ ] Jira transition discovery found `READY FOR DEVELOPMENT`
- [ ] The issue is now in `READY FOR DEVELOPMENT`
- [ ] The final Jira comment includes the ProductFlow handoff summary
- [ ] The workflow activity history contains the demo actions

## Failure and Recovery Notes

- **LLM unavailable:** stop, report the error, and preserve the existing workflow state.
- **Confluence unavailable:** continue with Jira evidence and state in the narration that Confluence discovery was skipped.
- **Missing approval:** do not allow mockup generation or final readiness progression.
- **Version drift:** create a new solution or requirement version and repeat the relevant approval.
- **Transition unavailable:** preserve all records and workflow state; do not retry an arbitrary transition.
- **Permission failure:** verify Jira, Forge storage, and LLM permissions in the installation guide.

## Demo Recording Notes

Suggested recording length: 6–8 minutes.

1. 0:00–0:45 — explain the unstructured customer-feedback problem
2. 0:45–1:45 — show Requirement and versioning
3. 1:45–2:45 — show Product Context and evidence
4. 2:45–4:00 — show Solution and constrained prototype
5. 4:00–5:00 — show Validation and drift protection
6. 5:00–6:00 — show Mockup and mockup approval
7. 6:00–7:15 — show handoff and Jira transition
8. 7:15–8:00 — summarize version integrity and Rovo handoff
