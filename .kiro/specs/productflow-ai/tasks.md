# Implementation Plan

## Overview
ProductFlow is a Forge-native Jira app that turns an existing Jira issue into a guided requirement-lifecycle workflow across six tabs (Requirement, Product Context, Solution, Validation, Mockup/UI, Development Ready). It is built exclusively with `@forge/react`, `@forge/resolver`, `@forge/kvs` (Custom Entity Store), `@forge/api`, `@forge/llm`, and the Forge CLI. It persists immutable requirement/solution/mockup versions and approvals and transitions the issue safely to READY FOR DEVELOPMENT. The plan is executed in a vertical-slice build order, and all 20 design correctness properties are covered by property-based tests.

## Status Summary
**Implementation Status: 0% Complete / Not started**

### ⏳ Pending Tasks:
- All tasks are pending; no implementation has begun.
- Prerequisite tasks (1–3): site permissions verification, Forge-native dependency update, reference-app scaffold.
- Vertical-slice tasks (4–6, 8–13): the nine slices, each with implementation coding work plus `*`-marked property-based test subtasks.
- Checkpoint tasks (7, 14): ensure all tests pass at sensible cadence points (after Slice 3 and after Slice 9).
- Documentation tasks (15–16) and the final sample-data demo task (17).

### 📝 Notes:
- This is a fresh plan; every task below is unchecked (`- [ ]`) and awaiting execution.
- All property-based test subtasks (marked with `*`) validate the design's correctness Properties 1–20.
- The reference app at `../Codegeist-25` uses `openai` and an `api.openai.com` fetch; these are intentionally dropped in favor of `@forge/llm` and must NOT be copied.

## Tasks

- [x] 1. Verify site permissions and access on https://codegeist2025sandip.atlassian.net/
  - Write a transitions-assertion script that calls `GET /rest/api/3/issue/{key}/transitions` and asserts the TODO→IN PROGRESS→IN REVIEW→READY FOR DEVELOPMENT transitions exist on a test issue
  - Write a permissions/scopes checklist fixture documenting admin ability to approve the `llm` module (major-version Forge upgrade needing admin approval), Jira scopes (read:jira-work, write:jira-work, read:jira-user, storage:app, plus comment/transition scopes), Confluence access if discovery is demoed, forge tunnel/deploy access, and `useProductContext` + `JIRA_ISSUE_CHANGED` availability
  - Note web/Forge-doc research is pre-approved
  - _Requirements: 9.1, 9.2, 9.5, 10.1, 10.4, 1.3_

- [x] 2. Initialize Forge app and update all dependencies to Forge-native versions
  - Scaffold the Forge app; write `package.json` and `manifest.yml`
  - Drop `openai` and the `api.openai.com` fetch (the reference app uses them — DO NOT copy); use `@forge/llm` for AI
  - Keep `@forge/react`, `@forge/resolver`, `@forge/api`, `@forge/bridge`; dev deps eslint, jest, babel-jest, @babel/core, @babel/preset-env, fast-check, eslint-plugin-react-hooks; add `@forge/llm` + `ajv` (or zod)
  - Pin current compatible versions; run `npm install`, `forge lint`, JS validation
  - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

  - [x]* 2.1 Write property test for Forge-native dependency tree
    - Assert the runtime dependency tree contains only Forge-native packages and no `openai` or external-host entries
    - **Validates: Requirements 13.1, 13.2, 13.5, 13.8**

- [x] 3. Scaffold ProductFlow using the reference app structure at ../Codegeist-25
  - Scaffold ProductFlow in the reference src structure (config/, frontend/, models/, resolvers/, tests/, index.js handler; eslint/babel/jest/fast-check config)
  - Write a reference-pattern note file documenting resolver/frontend organization and PBT conventions and explicitly noting OpenAI call sites become `@forge/llm` `chat()`
  - Adapt AI call sites to `@forge/llm`
  - _Requirements: 11.3, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

- [x] 4. Build Forge app shell, Jira issue panel, issue action, and six-tab modal
  - Write `manifest.yml` with `jira:issuePanel`, `jira:issueAction` (`viewportSize: large`, `render: native`), `llm` module (`model: [claude]`), all seven storage entities (`workflow-state`, `requirement-version`, `solution-version`, `mockup-version`, `approval`, `mockup-approval`, `activity-history`) and scopes
  - Implement `JiraContextService` reading `useProductContext` (issue.id/key/project) and fetching summary/description/status via `requestJira`
  - Implement `WorkflowModal` hosting six `Tabs` + `ProgressTracker`
  - Implement `getIssueContext` and `getWorkflowState` resolvers
  - _Requirements: 1.1, 1.2, 1.4, 13.1, 13.2, 13.3, 13.6_

  - [x]* 4.1 Write property test for issue context extraction round-trip
    - **Property 16: Issue context extraction round-trip**
    - **Validates: Requirements 1.1, 1.3**

  - [x] 4.2 Mount panel and modal and assert six tabs render
    - Assert the issue panel renders the Workflow_State and the issue action opens the large modal with all six workflow tabs
    - **Validates: Requirements 1.1, 1.2, 1.4**

- [x] 5. Implement Requirement tab, AI extraction, and immutable requirement versions
  - Implement `AiService` (assemble prompt, call `@forge/llm` `chat()`) and `AiValidator` (parse JSON, validate the requirement schema, deterministic)
  - Implement `extractRequirement` to create an immutable `Requirement_Version` via `keyPolicy: 'FAIL_IF_EXISTS'` and update `workflow-state.currentRequirementVersionId`
  - Implement `saveCustomerNotes`
  - On validation rejection, discard output and surface an error with no record created
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 11.1, 11.2_

  - [ ]* 5.1 Write property test for requirement version round-trip identity
    - **Property 1: Requirement version round-trip identity**
    - **Validates: Requirements 3.1, 2.6**

  - [ ]* 5.2 Write property test for requirement version growth and immutability
    - **Property 2: Requirement version growth and immutability**
    - **Validates: Requirements 3.2, 3.3, 2.6**

  - [ ]* 5.3 Write property test for AI schema gate with deterministic validation
    - **Property 8: AI schema gate with deterministic validation**
    - **Validates: Requirements 11.1, 2.4**

  - [ ]* 5.4 Write property test for AI rejection producing no stored records
    - **Property 9: AI rejection produces no stored records**
    - **Validates: Requirements 11.2, 2.5**

- [x] 6. Implement StorageService, Workflow_State pointer management, and append-only activity log
  - Implement `StorageService` wrapping `@forge/kvs` with scoped keys (`{prefix}:{issueId}:{id}`), `MetadataField.CREATED_AT`, and `by-issue` partitioned queries
  - Implement `workflow-state` (`OVERRIDE`) with current pointers (requirement/solution/mockup/approval)
  - Implement `ActivityService` appending immutable `activity-history` records
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 3.1_

  - [ ]* 6.1 Write property test for storage scoping and cross-issue isolation
    - **Property 14: Storage scoping and cross-issue isolation**
    - **Validates: Requirements 12.1, 12.2**

  - [ ]* 6.2 Write property test for Workflow_State field round-trip
    - **Property 15: Workflow_State field round-trip**
    - **Validates: Requirements 2.2, 4.3**

- [x] 7. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 8. Implement Product Context tab: Jira/Confluence discovery, evidence, and recommendation
  - Implement `searchProductContext` JQL via `requestJira`
  - Implement conditional Confluence CQL via `requestConfluence` only when configured (skip silently otherwise)
  - Implement `saveEvidence`
  - Implement `recommendApproach` (LLM + recommendation schema: reuse/configure/extend/new) with validation
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

  - [ ]* 8.1 Write property test for AI schema gate (recommendation)
    - **Property 8: AI schema gate with deterministic validation**
    - **Validates: Requirements 4.5, 11.1**

  - [ ]* 8.2 Write property test for AI rejection producing no stored records (recommendation)
    - **Property 9: AI rejection produces no stored records**
    - **Validates: Requirements 4.6, 11.2**

  - [ ]* 8.3 Write property test for Workflow_State field round-trip (evidence)
    - **Property 15: Workflow_State field round-trip**
    - **Validates: Requirements 4.3**

- [x] 9. Implement Solution tab: solution generation, constrained prototype, and rendering
  - Implement `generateSolution` (LLM + validate)
  - Implement `generatePrototype` (LLM + validate + security gate: allowed component types only, no code/HTML, HTTPS images only)
  - Implement `PrototypeRenderer` mapping the validated tree to `@forge/react` components
  - Implement `saveSolutionVersion` immutable via `FAIL_IF_EXISTS`
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 6.1, 6.2, 6.3_

  - [ ]* 9.1 Write property test for solution version round-trip identity
    - **Property 3: Solution version round-trip identity**
    - **Validates: Requirements 6.1, 5.7**

  - [ ]* 9.2 Write property test for solution version growth and immutability
    - **Property 4: Solution version growth and immutability**
    - **Validates: Requirements 6.2, 6.3, 5.7**

  - [ ]* 9.3 Write property test for prototype and mockup security gate
    - **Property 10: Prototype and mockup security gate**
    - **Validates: Requirements 5.6, 5.3**

  - [ ]* 9.4 Write property test for prototype and mockup rendering structure preservation
    - **Property 11: Prototype and mockup rendering structure preservation**
    - **Validates: Requirements 5.5, 5.2**

- [x] 10. Implement Validation tab: approval bound to exact versions and drift invalidation
  - Implement `recordApproval` writing an immutable `approval` (reviewer, timestamp, feedback, exact requirementVersionId/solutionVersionId) and updating `workflow-state.currentApprovalId`
  - Implement the validity predicate (`requirementVersionId == currentRequirementVersionId AND solutionVersionId == currentSolutionVersionId`)
  - Implement drift invalidation via pointer comparison when newer versions save
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [ ]* 10.1 Write property test for approval binding and round-trip
    - **Property 5: Approval binding and round-trip**
    - **Validates: Requirements 7.2, 7.3**

  - [ ]* 10.2 Write property test for approval version-drift invalidation
    - **Property 6: Approval version-drift invalidation**
    - **Validates: Requirements 7.4, 7.5**

- [x] 11. Implement Mockup/UI tab, mockup approval, and Rovo banner
  - Implement `MockupService` + mockup schema (reuse the prototype allow-list/security gate)
  - Implement `generateMockup` gated on a matching approval, creating an immutable `Mockup_Version` linked to current requirement+solution versions
  - Implement `recordMockupApproval` bound to exact `mockupVersionId`
  - Implement mockup drift invalidation via pointer comparison
  - Implement the `Rovo_Banner` on `DevelopmentReadyTab` (`SectionMessage` `appearance="info"`, text "Use Rovo to build the feature"). Progression to Dev Ready requires a valid mockup approval
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 9.7_

  - [ ]* 11.1 Write property test for mockup version round-trip identity
    - **Property 17: Mockup version round-trip identity**
    - **Validates: Requirements 8.7, 8.10**

  - [ ]* 11.2 Write property test for mockup version growth and immutability
    - **Property 18: Mockup version growth and immutability**
    - **Validates: Requirements 8.8, 8.9, 8.7**

  - [ ]* 11.3 Write property test for mockup approval binding and round-trip
    - **Property 19: Mockup approval binding and round-trip**
    - **Validates: Requirements 8.11, 8.12**

  - [ ]* 11.4 Write property test for mockup approval version-drift invalidation
    - **Property 20: Mockup approval version-drift invalidation**
    - **Validates: Requirements 8.13, 8.14**

  - [ ]* 11.5 Write property test for prototype and mockup security gate (mockup)
    - **Property 10: Prototype and mockup security gate**
    - **Validates: Requirements 8.6, 8.4**

  - [ ] 11.6 Assert the Rovo_Banner SectionMessage renders
    - Assert the `Rovo_Banner` `SectionMessage` renders with appearance info and the required text "Use Rovo to build the feature"
    - **Validates: Requirements 9.7**

- [x] 12. Implement Development Ready tab, handoff generation, and safe Jira transitions
  - Implement `checkReadiness` completeness predicate (current requirement/solution/mockup versions + matching approvals)
  - Implement `generateHandoff` (LLM + handoff schema validation)
  - Implement Jira comment/field update via `requestJira`
  - Implement `JiraTransitionService` that discovers transitions, matches by `to.name == Target_Status`, executes only that one, and on unavailability returns an error while preserving `Workflow_State`
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 10.1, 10.2, 10.3, 10.4, 10.5_

  - [ ]* 12.1 Write property test for completeness gate for development readiness
    - **Property 7: Completeness gate for development readiness**
    - **Validates: Requirements 9.1, 8.14, 7.5**

  - [ ]* 12.2 Write property test for transition safety and name-based matching
    - **Property 12: Transition safety and name-based matching**
    - **Validates: Requirements 10.2, 10.3, 10.5**

  - [ ]* 12.3 Write property test for state and record preservation on transition failure
    - **Property 13: State and record preservation on transition failure**
    - **Validates: Requirements 10.4, 10 invariant**

  - [ ]* 12.4 Write property test for AI schema gate (handoff)
    - **Property 8: AI schema gate with deterministic validation**
    - **Validates: Requirements 9.3, 11.1**

  - [ ]* 12.5 Write property test for AI rejection producing no stored records (handoff)
    - **Property 9: AI rejection produces no stored records**
    - **Validates: Requirements 9.4, 11.2**

- [ ] 13. Wire milestone transitions, activity history, error handling, and live refresh
  - Apply the Logical_Mapping milestone transitions (IN PROGRESS on workflow started; IN REVIEW on awaiting validation/mockup approval; READY FOR DEVELOPMENT on approved+handoff)
  - Wire `ActivityService` on every workflow action
  - Add error handling for LLM/storage/permission failures
  - Implement `JIRA_ISSUE_CHANGED` refresh on the issue panel
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 12.1, 12.2, 12.3, 12.4_

  - [ ] 13.1 Write end-to-end test of the full workflow and run the property suite green
    - Test the open→extract→context→solution→validate→mockup→approve→handoff→transition flow
    - Run the full property-based test suite (Properties 1–20) green
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 12.1, 12.2, 12.3, 12.4**

- [x] 14. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 15. Create developer and user documentation
  - Write README.md with project overview, installation, and structure
  - Write USER_GUIDE.md documenting the six-tab workflow and the Rovo banner
  - _Requirements: All_

- [x] 16. Create installation and deployment guide
  - Write INSTALLATION.md with forge create/install/deploy, required Jira permissions, the llm module admin-approval step, and troubleshooting
  - _Requirements: All_

- [ ] 17. Create sample data and run an end-to-end demo on a real Jira issue
  - Write sample customer notes, seeded Jira/Confluence evidence fixtures, and demo prompts that produce realistic output at each of the six tabs
  - Run the full lifecycle on a real issue on https://codegeist2025sandip.atlassian.net/ ending at transition to READY FOR DEVELOPMENT
  - Write a demo script/narration covering all six tabs
  - _Requirements: All_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["3"] },
    { "id": 3, "tasks": ["4.1", "4.2"] },
    { "id": 4, "tasks": ["5.1", "5.2", "5.3", "5.4"] },
    { "id": 5, "tasks": ["6.1", "6.2"] },
    { "id": 6, "tasks": ["7"] },
    { "id": 7, "tasks": ["8.1", "8.2", "8.3"] },
    { "id": 8, "tasks": ["9.1", "9.2", "9.3", "9.4"] },
    { "id": 9, "tasks": ["10.1", "10.2"] },
    { "id": 10, "tasks": ["11.1", "11.2", "11.3", "11.4", "11.5", "11.6"] },
    { "id": 11, "tasks": ["12.1", "12.2", "12.3", "12.4", "12.5"] },
    { "id": 12, "tasks": ["13.1"] },
    { "id": 13, "tasks": ["14"] },
    { "id": 14, "tasks": ["15", "16"] },
    { "id": 15, "tasks": ["17"] }
  ]
}
```

The nine vertical slices map to the requirement lifecycle stages as follows: Slice 1 (Task 4, app shell), Slice 2 (Task 5, Requirement), Slice 3 (Task 6, storage), Slice 4 (Task 8, Product Context), Slice 5 (Task 9, Solution), Slice 6 (Task 10, Validation), Slice 7 (Task 11, Mockup + Rovo banner), Slice 8 (Task 12, Development Ready), and Slice 9 (Task 13, polish), with checkpoints at Task 7 (after Slice 3) and Task 14 (after Slice 9), followed by documentation (Tasks 15–16) and the final sample-data demo (Task 17).

## Notes

- Property-based tests use `fast-check` (minimum 100 iterations) and mock `@forge/api`, `@forge/llm`, and the Custom Entity Store.
- The reference app `../Codegeist-25` uses external `openai` which ProductFlow must NOT copy; use `@forge/llm` instead.
- The `llm` module is a major-version Forge upgrade needing admin approval.
- The sample-data demo (Task 17) runs on https://codegeist2025sandip.atlassian.net/.
