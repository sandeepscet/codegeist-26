# Requirements Document

## Introduction

ProductFlow is a requirement lifecycle workspace embedded in Jira as a Forge-native application. The existing Jira issue serves as the requirement source of truth. A user opens a Jira issue, launches ProductFlow through a Jira issue panel or issue action, and completes a guided workflow using tabs inside a large modal. ProductFlow updates the Jira issue status at meaningful workflow milestones, ultimately transitioning the issue from TODO to READY FOR DEVELOPMENT, subject to the Jira workflow transitions available for the issue.

The workflow consists of six tabs: Requirement, Product Context, Solution, Validation, Mockup/UI, and Development Ready. ProductFlow uses the Forge LLMs API for requirement extraction, clarification, solution recommendation, prototype schema generation, mockup generation, and readiness checks. ProductFlow persists immutable requirement versions, solution versions, mockup versions, approvals, and activity history in the Forge Custom Entity Store, with every record linked to the current Jira issue ID and the Forge installation.

ProductFlow is built exclusively with Atlassian Forge-native capabilities: the Forge UI Kit using `@forge/react`, Forge Functions and `@forge/resolver`, the Forge Custom Entity Store, Forge Jira APIs using `@forge/api`, the Forge LLMs API using `@forge/llm`, and the Forge CLI. ProductFlow does not use Next.js, Express, Supabase, Firebase, external databases, external hosting, external authentication, external AI APIs, or external routing infrastructure.

## Glossary

- **ProductFlow**: The Forge-native Jira application that provides the requirement lifecycle workflow.
- **Jira_Issue**: An existing Jira issue that is the source of truth for a requirement.
- **Issue_Panel**: The Jira issue panel that displays the ProductFlow status and the next required action.
- **Issue_Action**: The Jira issue action labeled "Open ProductFlow".
- **Workflow_Modal**: The large modal that contains the ProductFlow workflow and the six workflow tabs.
- **Requirement_Tab**: The workflow tab that reads Jira issue details and extracts structured requirements.
- **Product_Context_Tab**: The workflow tab that searches related Jira issues and Confluence pages and recommends a build approach.
- **Solution_Tab**: The workflow tab that generates a solution description and an interactive prototype schema.
- **Validation_Tab**: The workflow tab that records approval or change requests bound to exact requirement and solution versions.
- **Mockup_UI_Tab**: The workflow tab that generates a refined UI mockup from the approved requirement and solution versions and records mockup approvals bound to the exact mockup version.
- **Development_Ready_Tab**: The workflow tab that validates completeness, generates the handoff, and transitions the Jira issue to the Target_Status.
- **Rovo_Banner**: A purely informational Forge UI Kit SectionMessage with appearance info displayed on the Development_Ready_Tab, containing the message "Use Rovo to build the feature", where Rovo is the Atlassian AI agent.
- **Forge_Custom_Entity_Store**: The Forge persistence store used by ProductFlow to store all records.
- **Forge_LLMs_API**: The Forge large language model API used for AI generation and validation tasks.
- **Jira_Transition_Service**: The component that reads the available Jira workflow transitions and executes the transition that leads to the Target_Status.
- **Target_Status**: The configured target status for an approved and handed-off requirement. Initial value: READY FOR DEVELOPMENT.
- **Logical_Mapping**: The mapping of ProductFlow milestones to Jira statuses: workflow started to IN PROGRESS, awaiting validation to IN REVIEW, awaiting mockup approval to IN REVIEW, approved and handoff complete to READY FOR DEVELOPMENT.
- **Requirement_Version**: An immutable record of a structured requirement at a point in time, linked to a Jira_Issue, identified by a unique version identifier and a creation timestamp.
- **Solution_Version**: An immutable record of a solution description and a prototype schema at a point in time, linked to a Jira_Issue, identified by a unique version identifier and a creation timestamp.
- **Mockup_Version**: An immutable record of a refined UI mockup at a point in time, linked to a Jira_Issue and to the Requirement_Version and Solution_Version it was generated from, identified by a unique version identifier and a creation timestamp.
- **Prototype_Schema**: A structured, schema-validated description of an interactive prototype rendered with supported Forge UI components.
- **Approval**: A record binding a reviewer identity, timestamp, and feedback to exact Requirement_Version and Solution_Version identifiers.
- **Mockup_Approval**: A record binding a reviewer identity, timestamp, and feedback to the exact Mockup_Version identifier.
- **AI_Validator**: The component that validates every Forge_LLMs_API response against the strict schema defined for the response type before use.
- **Installation_Context**: The combination of the Forge installation identifier and the Jira_Issue ID used to scope all stored records.
- **Workflow_State**: The persisted state of ProductFlow progress for a Jira_Issue, including the active tab, the current Requirement_Version identifier, the current Solution_Version identifier, and the completed steps.
- **Customer_Notes**: Free-text notes pasted by a user into the Requirement_Tab.

## Requirements

### Requirement 1: Jira Issue Entry Point

**User Story:** As a Jira user, I want to launch ProductFlow from a Jira issue, so that I can run the requirement workflow without leaving Jira.

#### Acceptance Criteria

1. WHEN a Jira_Issue is opened, THE Issue_Panel SHALL display the current ProductFlow Workflow_State and the next required action.
2. WHEN the user selects the Issue_Action labeled "Open ProductFlow", THE ProductFlow SHALL open the Workflow_Modal containing the six workflow tabs.
3. WHEN the Workflow_Modal opens, THE ProductFlow SHALL read the Jira_Issue ID, key, project, summary, description, and status from the Forge context.
4. THE Workflow_Modal SHALL render at a large modal size to accommodate the six workflow tabs.

### Requirement 2: Requirement Tab — Extraction and Editing

**User Story:** As a product manager, I want to extract structured requirements from the Jira issue and customer notes, so that I can refine and version the requirement.

#### Acceptance Criteria

1. WHEN the Requirement_Tab loads, THE Requirement_Tab SHALL display the Jira_Issue summary, description, and status read from the Forge context.
2. WHEN the user pastes Customer_Notes into the Requirement_Tab, THE Requirement_Tab SHALL accept and store the Customer_Notes for the Jira_Issue.
3. WHEN the user requests requirement extraction, THE Forge_LLMs_API SHALL extract structured requirements from the Jira_Issue description and the stored Customer_Notes.
4. WHEN structured requirements are produced, THE AI_Validator SHALL validate the structured requirements against the requirement schema before display.
5. WHEN the AI_Validator rejects the structured requirements, THE Requirement_Tab SHALL display an error message identifying the validation failure and discard the rejected output.
6. WHEN the user edits or clarifies the structured requirements, THE Requirement_Tab SHALL persist the edited requirements as a new Requirement_Version linked to the Jira_Issue.

### Requirement 3: Requirement Version Immutability

**User Story:** As a product manager, I want requirement versions to be immutable, so that I can audit the full history of a requirement.

#### Acceptance Criteria

1. WHEN a Requirement_Version is saved, THE Forge_Custom_Entity_Store SHALL store the Requirement_Version with a unique version identifier and a creation timestamp.
2. WHILE a Requirement_Version exists, THE ProductFlow SHALL preserve the Requirement_Version contents without modification.
3. WHEN the user saves an edited requirement, THE ProductFlow SHALL create a new Requirement_Version rather than modifying an existing Requirement_Version.

#### Correctness Properties

- **Round-trip identity**: A saved Requirement_Version, when re-read by its version identifier, SHALL equal the originally saved record.
- **Version growth**: Saving an edited requirement SHALL increase the count of Requirement_Version records for the Jira_Issue by exactly one without altering any previously stored Requirement_Version record.
- **Immutability**: For any sequence of subsequent saves, the contents of a previously stored Requirement_Version SHALL remain unchanged.

### Requirement 4: Product Context Tab — Discovery

**User Story:** As a product manager, I want to discover related Jira issues and Confluence pages, so that I can decide whether to reuse, configure, extend, or build new.

#### Acceptance Criteria

1. WHEN the Product_Context_Tab loads, THE Product_Context_Tab SHALL search Jira issues related to the current Jira_Issue summary and description.
2. WHERE Confluence is supported and configured for the Forge installation, THE Product_Context_Tab SHALL search Confluence pages related to the current Jira_Issue.
3. WHEN the user selects one or more related Jira issues or Confluence pages, THE Product_Context_Tab SHALL store the selected evidence linked to the Jira_Issue.
4. WHEN related evidence is selected, THE Forge_LLMs_API SHALL recommend one of reuse, configure, extend, or new feature.
5. WHEN a recommendation is produced, THE AI_Validator SHALL validate the recommendation against the recommendation schema before display.
6. WHEN the AI_Validator rejects the recommendation, THE Product_Context_Tab SHALL display an error message identifying the validation failure and discard the rejected recommendation.

### Requirement 5: Solution Tab — Generation and Prototyping

**User Story:** As a product manager, I want a generated solution and an interactive prototype, so that I can validate the proposed approach.

#### Acceptance Criteria

1. WHEN the user requests a solution, THE Forge_LLMs_API SHALL generate a solution description from the current Requirement_Version and the selected product context evidence.
2. WHEN the user requests a prototype, THE Forge_LLMs_API SHALL generate a Prototype_Schema constrained to supported Forge UI components.
3. WHEN a Prototype_Schema is produced, THE AI_Validator SHALL validate the Prototype_Schema against the prototype schema before rendering.
4. WHEN the AI_Validator rejects the Prototype_Schema, THE Solution_Tab SHALL display an error message identifying the validation failure and discard the rejected Prototype_Schema.
5. THE Solution_Tab SHALL render a validated Prototype_Schema using supported Forge UI components.
6. IF generated content contains executable code or arbitrary HTML, THE AI_Validator SHALL reject the content before rendering.
7. WHEN the user edits the solution, THE Solution_Tab SHALL persist the solution as a new Solution_Version linked to the Jira_Issue.

### Requirement 6: Solution Version Immutability

**User Story:** As a product manager, I want solution versions to be immutable, so that I can audit the full history of a solution.

#### Acceptance Criteria

1. WHEN a Solution_Version is saved, THE Forge_Custom_Entity_Store SHALL store the Solution_Version with a unique version identifier and a creation timestamp.
2. WHILE a Solution_Version exists, THE ProductFlow SHALL preserve the Solution_Version contents without modification.
3. WHEN the user saves an edited solution, THE ProductFlow SHALL create a new Solution_Version rather than modifying an existing Solution_Version.

#### Correctness Properties

- **Round-trip identity**: A saved Solution_Version, when re-read by its version identifier, SHALL equal the originally saved record.
- **Version growth**: Saving an edited solution SHALL increase the count of Solution_Version records for the Jira_Issue by exactly one without altering any previously stored Solution_Version record.
- **Immutability**: For any sequence of subsequent saves, the contents of a previously stored Solution_Version SHALL remain unchanged.

### Requirement 7: Validation Tab — Approval Bound to Versions

**User Story:** As a reviewer, I want to approve or request changes against exact requirement and solution versions, so that approval is unambiguous.

#### Acceptance Criteria

1. WHEN the Validation_Tab loads, THE Validation_Tab SHALL display the current Requirement_Version and the current Solution_Version together with their version identifiers.
2. WHEN the reviewer approves, THE Validation_Tab SHALL record an Approval containing the reviewer identity, the timestamp, the feedback, and the exact Requirement_Version identifier and Solution_Version identifier.
3. WHEN the reviewer requests changes, THE Validation_Tab SHALL record the change request containing the reviewer identity, the timestamp, the feedback, and the exact Requirement_Version identifier and Solution_Version identifier.
4. WHILE a newer Requirement_Version or a newer Solution_Version is saved after an Approval, THE ProductFlow SHALL mark the previous Approval as no longer applicable to the current versions.
5. THE Development_Ready_Tab SHALL require an Approval whose Requirement_Version identifier and Solution_Version identifier each equal the current versions of the Jira_Issue.

#### Correctness Properties

- **Approval binding**: An Approval SHALL be considered valid for development readiness only when the Approval Requirement_Version identifier equals the current Requirement_Version identifier of the Jira_Issue and the Approval Solution_Version identifier equals the current Solution_Version identifier of the Jira_Issue.
- **Version drift invalidation**: After a new Requirement_Version or a new Solution_Version is saved, every prior Approval SHALL be excluded from the set of approvals valid for the current versions.

### Requirement 8: Mockup/UI Tab — Generation, Immutability, and Approval

**User Story:** As a product manager, I want to generate a refined UI mockup from the approved requirement and solution versions and approve it, so that the development handoff includes a validated interface design.

#### Acceptance Criteria

1. WHEN the Mockup_UI_Tab loads, THE Mockup_UI_Tab SHALL display the current Requirement_Version and the current Solution_Version together with their version identifiers.
2. WHEN the Mockup_UI_Tab loads, THE Mockup_UI_Tab SHALL require an Approval valid for the current Requirement_Version and the current Solution_Version before allowing mockup generation.
3. WHEN the user requests a mockup, THE Forge_LLMs_API SHALL generate a refined UI mockup from the current Requirement_Version, the current Solution_Version, and the matching Approval.
4. WHEN a mockup is produced, THE AI_Validator SHALL validate the mockup output against the mockup schema before use or rendering.
5. WHEN the AI_Validator rejects the mockup output, THE Mockup_UI_Tab SHALL display an error message identifying the validation failure and discard the rejected output.
6. IF the mockup output contains executable code or arbitrary HTML, THEN THE AI_Validator SHALL reject the output before use or rendering.
7. WHEN a Mockup_Version is saved, THE Forge_Custom_Entity_Store SHALL store the Mockup_Version with a unique version identifier and a creation timestamp, linked to the Jira_Issue and to the Requirement_Version and Solution_Version it was generated from.
8. WHILE a Mockup_Version exists, THE ProductFlow SHALL preserve the Mockup_Version contents without modification.
9. WHEN the user saves an edited mockup, THE ProductFlow SHALL create a new Mockup_Version rather than modifying an existing Mockup_Version.
10. WHEN the Mockup_UI_Tab loads, THE Mockup_UI_Tab SHALL display the current Mockup_Version together with its version identifier.
11. WHEN the reviewer approves the mockup, THE Mockup_UI_Tab SHALL record a Mockup_Approval containing the reviewer identity, the timestamp, the feedback, and the exact Mockup_Version identifier.
12. WHEN the reviewer requests changes to the mockup, THE Mockup_UI_Tab SHALL record the change request containing the reviewer identity, the timestamp, the feedback, and the exact Mockup_Version identifier.
13. WHILE a newer Mockup_Version is saved after a Mockup_Approval, THE ProductFlow SHALL mark the previous Mockup_Approval as no longer applicable to the current Mockup_Version.
14. THE Mockup_UI_Tab SHALL require a Mockup_Approval whose Mockup_Version identifier equals the current Mockup_Version identifier of the Jira_Issue before allowing progression to the Development_Ready_Tab.

#### Correctness Properties

- **Round-trip identity**: A saved Mockup_Version, when re-read by its version identifier, SHALL equal the originally saved record.
- **Version growth**: Saving an edited mockup SHALL increase the count of Mockup_Version records for the Jira_Issue by exactly one without altering any previously stored Mockup_Version record.
- **Immutability**: For any sequence of subsequent saves, the contents of a previously stored Mockup_Version SHALL remain unchanged.
- **Mockup approval binding**: A Mockup_Approval SHALL be considered valid for development readiness only when the Mockup_Approval Mockup_Version identifier equals the current Mockup_Version identifier of the Jira_Issue.
- **Mockup version drift invalidation**: After a new Mockup_Version is saved, every prior Mockup_Approval SHALL be excluded from the set of mockup approvals valid for the current Mockup_Version.

### Requirement 9: Development Ready Tab — Completeness and Handoff

**User Story:** As a product manager, I want to validate completeness and hand off to development, so that the Jira issue becomes ready for development.

#### Acceptance Criteria

1. WHEN the Development_Ready_Tab loads, THE Development_Ready_Tab SHALL validate that a current Requirement_Version, a current Solution_Version, a matching Approval, a current Mockup_Version, and a matching Mockup_Approval exist for the Jira_Issue.
2. WHEN completeness validation passes, THE Forge_LLMs_API SHALL generate acceptance criteria and an implementation handoff document from the current Requirement_Version and the current Solution_Version.
3. WHEN the handoff document is produced, THE AI_Validator SHALL validate the handoff document against the handoff schema before storage.
4. WHEN the AI_Validator rejects the handoff document, THE Development_Ready_Tab SHALL display an error message identifying the validation failure and discard the rejected handoff document.
5. WHEN completeness validation passes, THE Development_Ready_Tab SHALL update the relevant Jira fields or add a Jira comment containing the acceptance criteria and the handoff summary.
6. WHEN the Jira workflow transition to the Target_Status is available, THE Jira_Transition_Service SHALL transition the Jira_Issue to the Target_Status.
7. WHEN the Development_Ready_Tab loads, THE Development_Ready_Tab SHALL display a Rovo_Banner as a Forge UI Kit SectionMessage with appearance info containing the message "Use Rovo to build the feature".

### Requirement 10: Jira Status Management — Transition Safety

**User Story:** As a product manager, I want ProductFlow to update the Jira issue status only through available transitions, so that the Jira workflow is respected.

#### Acceptance Criteria

1. THE Jira_Transition_Service SHALL read the available workflow transitions for the current Jira_Issue before attempting any status change.
2. THE Jira_Transition_Service SHALL execute only the available transition whose target status equals the Target_Status.
3. THE ProductFlow SHALL apply the Logical_Mapping to drive Jira status changes at workflow milestones.
4. IF the transition whose target status equals the Target_Status is unavailable for the Jira_Issue, THEN THE ProductFlow SHALL display an error message identifying the unavailable transition and preserve the current Workflow_State.
5. WHERE a Jira project uses status names or transitions that differ from the Logical_Mapping, THE Jira_Transition_Service SHALL match by the transition target name read from the available transitions rather than assuming fixed status names.

#### Correctness Properties

- **Transition safety**: The Jira_Transition_Service SHALL execute a status transition only when an available transition whose target status equals the Target_Status exists for the Jira_Issue.
- **State preservation on failure**: When the required transition is unavailable, the Workflow_State of the Jira_Issue SHALL remain equal to the Workflow_State present before the transition attempt.
- **Invariant on partial failure**: A transition attempt that fails SHALL leave the set of stored Requirement_Version, Solution_Version, Mockup_Version, and Approval records unchanged.

### Requirement 11: AI Integration — Schema Validation

**User Story:** As a product manager, I want all AI output validated against strict schemas, so that invalid output cannot corrupt ProductFlow state.

#### Acceptance Criteria

1. THE AI_Validator SHALL validate every Forge_LLMs_API response against the strict schema defined for the response type before use.
2. WHEN a Forge_LLMs_API response fails schema validation, THE ProductFlow SHALL discard the response and display an error message identifying the validation failure.
3. THE ProductFlow SHALL use the Forge_LLMs_API for requirement extraction, clarification, solution recommendation, Prototype_Schema generation, mockup generation, and readiness checks.
4. THE ProductFlow SHALL obtain AI generation exclusively from the Forge_LLMs_API.

#### Correctness Properties

- **Schema gate**: For any Forge_LLMs_API response, the AI_Validator SHALL accept the response only when the response conforms to the strict schema for its response type, and SHALL reject the response otherwise.
- **Rejection side effect**: A rejected Forge_LLMs_API response SHALL produce no stored Requirement_Version, Solution_Version, Mockup_Version, or Approval record.
- **Round-trip schema validity**: For every response type, a response that the AI_Validator accepts SHALL also be accepted when re-validated, demonstrating deterministic validation.

### Requirement 12: Data Persistence — Scope and Records

**User Story:** As a product manager, I want ProductFlow records persisted and scoped to the Jira issue and the Forge installation, so that data is durable and isolated.

#### Acceptance Criteria

1. THE Forge_Custom_Entity_Store SHALL link every stored record to the Jira_Issue ID and the Forge installation identifier.
2. THE Forge_Custom_Entity_Store SHALL store Requirement_Version records, Solution_Version records, Mockup_Version records, Approval records, Mockup_Approval records, and activity history records.
3. THE ProductFlow SHALL maintain an activity history of workflow actions for the Jira_Issue.
4. THE ProductFlow SHALL represent the requirement record as the existing Jira_Issue without creating a new Jira epic or story.

#### Correctness Properties

- **Scoping invariant**: Every stored record SHALL carry an Installation_Context matching the Jira_Issue ID and the Forge installation identifier of the session that created the record.
- **Cross-issue isolation**: Retrieving records for one Jira_Issue SHALL return only records whose Installation_Context matches that Jira_Issue.

### Requirement 13: Forge-Native Technology Constraints

**User Story:** As a developer, I want ProductFlow built exclusively with Forge-native capabilities, so that the application deploys and operates within the Forge platform.

#### Acceptance Criteria

1. THE ProductFlow SHALL provide the user interface through the Forge UI Kit using `@forge/react`.
2. THE ProductFlow SHALL implement server logic through Forge Functions and `@forge/resolver`.
3. THE ProductFlow SHALL persist data through the Forge Custom Entity Store.
4. THE ProductFlow SHALL interact with Jira through Forge Jira APIs using `@forge/api`.
5. THE ProductFlow SHALL perform AI generation through the Forge LLMs API using `@forge/llm`.
6. THE ProductFlow SHALL use the Forge CLI for development, deployment, and testing.
7. THE ProductFlow SHALL obtain issue context and navigation through the Jira issue context and the Forge bridge.
8. THE ProductFlow SHALL obtain persistence, AI generation, and hosting exclusively from Forge-native capabilities.
