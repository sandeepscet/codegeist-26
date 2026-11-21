# ProductFlow User Guide

## Open ProductFlow

Open an existing Jira issue and use the **Open ProductFlow** issue action. The issue panel shows the current workflow state and the next required action.

## Six-Step Workflow

### 1. Requirement

Review the Jira summary, description, and status. Paste optional customer notes, extract the requirement, review it, and save a requirement version. Edited requirements create new immutable versions.

### 2. Product Context

Search related Jira issues and, when configured, Confluence pages. Select the evidence that should inform the solution and request an approach recommendation:

- Reuse
- Configure
- Extend
- New feature

### 3. Solution

Generate a solution from the current requirement and selected evidence. Generate a Forge UI prototype, review it, and save an edited solution as a new solution version.

### 4. Validation

Review the exact requirement and solution version identifiers. Approve or request changes. An approval is valid only for those exact versions; edits invalidate it for readiness purposes.

### 5. Mockup/UI

After a matching requirement-and-solution approval exists, generate a UI mockup. Review and approve the exact mockup version. Edited mockups create new immutable versions and require fresh approval.

### 6. Development Ready

The tab checks for:

- A current requirement version
- A current solution version
- A valid matching approval
- A current mockup version
- A valid matching mockup approval

When complete, generate the handoff and acceptance criteria. ProductFlow adds Jira information and attempts the configured `READY FOR DEVELOPMENT` transition only when the Jira workflow exposes that available transition.

## Rovo Banner

The Development Ready tab contains an informational banner reading:

> Use Rovo to build the feature

The banner is informational and does not start or control Rovo.

## Approval Rules

Saving a new requirement, solution, or mockup version makes earlier approvals non-applicable to the new versions. Review and approve again after edits.
