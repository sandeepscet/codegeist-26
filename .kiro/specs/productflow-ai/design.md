# Design Document — ProductFlow

## Overview

ProductFlow is a requirement-lifecycle workspace embedded in Jira as a Forge-native application. A Jira issue is the single source of truth for a requirement: the user opens an existing issue, launches ProductFlow through a Jira issue panel or issue action, and completes a guided workflow inside a large modal that hosts six tabs — Requirement, Product Context, Solution, Validation, Mockup/UI, and Development Ready. ProductFlow extracts and refines requirements, discovers related Jira/Confluence context, generates a solution with an interactive prototype, records approvals bound to exact versions, generates a refined UI mockup from the approved versions, records mockup approvals bound to the exact mockup version, validates readiness, and finally transitions the Jira issue from `TODO` toward `READY FOR DEVELOPMENT` using the transitions the issue's workflow actually exposes.

ProductFlow is built **exclusively** with Atlassian Forge-native capabilities. It uses the Forge UI Kit (`@forge/react`) for the front end, Forge Functions with `@forge/resolver` for server logic, the Forge Custom Entity Store (`@forge/kvs`) for persistence, Forge Jira APIs (`@forge/api`) for issue context/search/transitions, and the Forge LLMs API (`@forge/llm`) for all AI generation. There is no Next.js, no Express, no external database, no external hosting, no OAuth, no external AI API, and no client-side router. Storage is per-installation isolated by the Forge platform; cross-issue isolation is enforced by issue-keyed scoping.

### Design goals

- **Correctness first.** Version immutability, approval binding, transition safety, and AI schema validation are treated as invariants with explicit correctness properties (see Correctness Properties).
- **Forge-native only.** Every capability comes from a Forge platform primitive; no external infrastructure is introduced.
- **Safety over convenience.** Invalid AI output is discarded before it can touch persisted state; unavailable Jira transitions are never forced and never corrupt the workflow state.
- **Auditable history.** Requirement versions, solution versions, approvals, and activity are immutable, append-only records.

### Research summary (informs the design)

The following Forge platform facts were verified against current Atlassian documentation and shaped key decisions:

- **Custom Entity Store** (`@forge/kvs`, scope `storage:app`): data lives in named entities declared in `app.storage.entities` in `manifest.yml`. Each entity has typed `attributes` and `indexes` (simple or named with `partition`/`range`). Writes support `keyPolicy: 'FAIL_IF_EXISTS'` (write-once, never overwrite) and `OVERRIDE`. Reads can request `MetadataField.CREATED_AT` (a Unix timestamp). Limits: 20 entities, 7 indexes, 50 attributes per entity, 240 KiB per object, depth 31. **Once deployed to staging/production, entities and attributes cannot be deleted** (only added), so the schema is designed to be final up front. Queries return up to 10 results by default (max 100) with cursor pagination. ([Custom Entity Store API](https://developer.atlassian.com/platform/forge/storage-reference/entities-api/), [Defining Custom Entities](https://developer.atlassian.com/platform/forge/storage-reference/entities-manifest/), [Complex query](https://developer.atlassian.com/platform/forge/storage-reference/entities-api-query/))
- **Forge LLMs API** (`@forge/llm`): requires an `llm` module in `manifest.yml` (`modules.llm` with `key` and `model: [claude]`). Methods: `chat(Prompt)`, `stream(Prompt)`, `list()`. A `Prompt` is `{ model, messages, temperature?, max_completion_tokens?, top_p?, tools?, tool_choice? }`; the response is `{ choices: [{ finish_reason, message }], usage }`. The model returns **text content**; structured output is obtained by instructing the model to return JSON, then parsing and validating. Adding the `llm` module is a **major version upgrade requiring admin approval**. Some models (e.g. `claude-opus-4-7/4-8/5`, `claude-sonnet-5`) do not support `temperature`/`top_p` and both must be omitted. ([Forge LLMs API reference](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/), [Forge LLMs API](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/))
- **UI Kit** (`@forge/react` v10+): provides Tabs, Modal, Form, Stack/Box/Inline, Text/Heading, Button, Select, Radio group, Checkbox group, Text field/area, Image, Lozenge, Tag, Section message, Progress tracker, charts, ADF renderer, and more. There is **no raw-HTML component**; the `Frame` component renders static frontend (HTML/CSS/JS) and is deliberately excluded from prototype rendering to satisfy the no-executable-code/no-arbitrary-HTML requirement. ([UI Kit components](https://developer.atlassian.com/platform/forge/ui-kit-2/))
- **Jira issue action** (`jira:issueAction`): renders a modal when a menu item is selected; supports `viewportSize` of `small`/`medium`/`large`/`xlarge`/`max`/`resizable`, so `'large'` satisfies the large-modal requirement. `useProductContext` exposes `issue.id`, `issue.key`, `issue.type`, `issue.typeId`, `project.id`, `project.key`, `project.type`. `JIRA_ISSUE_CHANGED` events are available for live refresh. ([Jira issue action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-action/))
- **Jira REST API** (via `@forge/api`): available transitions come from `GET /rest/api/3/issue/{issueIdOrKey}/transitions` (returns `transitions[].id`, `.name`, `.to.name`, `.to.statusCategory`); a transition is executed with `POST /rest/api/3/issue/{issueIdOrKey}/transitions` body `{ transition: { id } }`. Issue fields (summary/description/status) come from `GET /rest/api/3/issue/{issueIdOrKey}?fields=...`. Search uses JQL (`POST /rest/api/3/search/jql` or classic `GET /rest/api/3/search`). The REST API never sets a status directly — it can only trigger an **available** transition, which is why transition discovery precedes execution.
- **Confluence REST API** (via `@forge/api` `requestConfluence`): `GET /wiki/rest/api/search?cql=...`, gated behind a Confluence scope and only invoked when Confluence is supported and configured for the installation.

## Architecture

ProductFlow is a single Forge app with two Jira modules and a resolver backend. All persistence and AI happen server-side in Forge Functions; the UI Kit front end is stateless presentation that calls resolver functions via `invoke`.

### High-level component architecture

```mermaid
flowchart LR
    subgraph Jira[Jira Issue View]
        IP[Issue_Panel<br/>jira:issuePanel]
        IA[Issue_Action<br/>jira:issueAction]
    end

    subgraph UIKit[Forge UI Kit Front End @forge/react]
        MOD[Workflow_Modal]
        T1[Requirement_Tab]
        T2[Product_Context_Tab]
        T3[Solution_Tab]
        T4[Validation_Tab]
        T6[Mockup_UI_Tab]
        T5[Development_Ready_Tab]
        REN[Prototype Renderer]
    end

    subgraph Resolver[Forge Functions @forge/resolver]
        Ctx[Context Resolver]
        ReqSvc[Requirement Service]
        CtxSvc[Product Context Service]
        SolSvc[Solution Service]
        ValSvc[Validation Service]
        MkSvc[Mockup Service]
        DrSvc[Development Ready Service]
        TrSvc[Jira Transition Service]
        StoreSvc[Storage Service]
        AISvc[AI Service + AI_Validator]
        ActSvc[Activity Service]
    end

    subgraph Platform[Forge Platform]
        LLM[Forge LLMs API<br/>@forge/llm]
        ENT[Custom Entity Store<br/>@forge/kvs]
        JAPI[Jira REST API<br/>@forge/api]
        CAPI[Confluence REST API<br/>@forge/api]
    end

    IP -->|invoke| Ctx
    IA -->|open modal| MOD
    MOD --> T1 & T2 & T3 & T4 & T6 & T5
    T1 --> ReqSvc
    T2 --> CtxSvc
    T3 --> SolSvc
    T3 --> REN
    T4 --> ValSvc
    T6 --> MkSvc
    T6 --> REN
    T5 --> DrSvc
    ReqSvc --> AISvc
    CtxSvc --> AISvc
    SolSvc --> AISvc
    MkSvc --> AISvc
    DrSvc --> AISvc
    AISvc -->|chat| LLM
    ReqSvc & CtxSvc & SolSvc & ValSvc & MkSvc & DrSvc --> StoreSvc
    StoreSvc --> ENT
    Ctx --> JAPI
    CtxSvc --> JAPI
    CtxSvc --> CAPI
    DrSvc --> JAPI
    TrSvc --> JAPI
    DrSvc --> TrSvc
    ReqSvc & CtxSvc & SolSvc & ValSvc & MkSvc & DrSvc --> ActSvc
    ActSvc --> StoreSvc
```

### Workflow state machine

ProductFlow's internal `Workflow_State` tracks progress per issue and maps workflow milestones to Jira statuses through the **Logical_Mapping**. ProductFlow never sets a Jira status directly; it always discovers an available transition whose target name equals the mapped target and executes it. The mapping is configurable; defaults are:

| ProductFlow milestone | Logical_Mapping target status |
|---|---|
| Workflow started (modal opened, first extraction) | `IN PROGRESS` |
| Awaiting validation (solution version ready) | `IN REVIEW` |
| Awaiting mockup approval (mockup version ready) | `IN REVIEW` |
| Approved + handoff complete | `READY FOR DEVELOPMENT` |

```mermaid
stateDiagram-v2
    [*] --> TODO
    TODO --> IN_PROGRESS: workflow started<br/>(transition discovered & executed)
    IN_PROGRESS --> IN_REVIEW: solution version ready<br/>awaiting validation
    IN_REVIEW --> IN_PROGRESS: change requested<br/>(new req/solution version saved)
    IN_REVIEW --> MOCKUP_REVIEW: requirement + solution approved<br/>mockup generated
    MOCKUP_REVIEW --> IN_REVIEW: mockup change requested<br/>(new mockup version saved)
    MOCKUP_REVIEW --> READY_FOR_DEVELOPMENT: mockup approved + handoff complete
    READY_FOR_DEVELOPMENT --> [*]

    note right of TODO
        No transition forced if
        IN PROGRESS transition unavailable.
    end note
    note right of MOCKUP_REVIEW
        Internal workflow step; maps to
        Jira status IN REVIEW (shared
        with awaiting validation).
    end note
    note right of READY_FOR_DEVELOPMENT
        Transition only if an available
        transition targets READY FOR DEVELOPMENT.
    end note
```

Each transition is gated by the Jira_Transition_Service: it reads available transitions, matches by `to.name == Target_Status`, and executes only that one. If no matching transition exists, the milestone is recorded as the next required action and the Jira status is left untouched — `Workflow_State` and all stored records are preserved (see Correctness Properties: transition safety and state preservation on failure).

### Forge-native technology constraints

The design deliberately maps each capability to a Forge primitive and excludes all external infrastructure:

| Capability | Forge primitive | Excluded alternative |
|---|---|---|
| UI | UI Kit `@forge/react` (`render: native`) | Next.js, React Router, custom HTML |
| Server logic | Forge Functions / `@forge/resolver` | Express, lambdas, external servers |
| Persistence | Custom Entity Store `@forge/kvs` | external DB, Supabase, Firebase |
| Jira access | `@forge/api` (asUser/asApp, requestJira) | direct OAuth to Jira |
| Confluence access | `@forge/api` requestConfluence (conditional) | external Confluence connectors |
| AI | `@forge/llm` chat()/stream() | external AI APIs, API keys |
| Context/navigation | `useProductContext`, `@forge/bridge` | custom auth/routing |
| Build/deploy/test | Forge CLI (`forge deploy`, `forge tunnel`) | external CI hosting |

## Components and Interfaces

### Front end (UI Kit, `@forge/react`)

- **`IssuePanel`** (`jira:issuePanel`): renders the current `Workflow_State` and the next required action. On open it invokes the `getWorkflowState` resolver. It subscribes to `JIRA_ISSUE_CHANGED` to refresh.
- **`IssueActionApp`** (`jira:issueAction`, `viewportSize: large`): the entry that opens the `Workflow_Modal`. Declared with `render: native` and `viewportSize: large` to satisfy the large-modal requirement.
- **`WorkflowModal`**: hosts the `Tabs` component with six tabs and a `ProgressTracker` showing milestone progress. It loads `Workflow_State` once and passes the issue context to each tab.
- **Tab components**: `RequirementTab`, `ProductContextTab`, `SolutionTab`, `ValidationTab`, `MockupUiTab`, `DevelopmentReadyTab`. Each is presentational: it calls resolver functions and renders the returned data. Tabs never read or write storage directly.
- **`PrototypeRenderer`**: a pure renderer that maps a validated `Prototype_Schema` tree to allowed UI Kit components. It accepts only the constrained node types (see Interactive Prototype Rendering). The `MockupUiTab` reuses this renderer (same allow-list and security gate) for refined UI mockups.
- **`MockupUiTab`**: displays the current requirement and solution versions with their identifiers, requires an approval valid for both before allowing mockup generation, generates a refined UI mockup via the Forge LLMs API, validates it through the `AiValidator`, renders the validated mockup tree, and records a `Mockup_Approval` bound to the exact current `Mockup_Version`.
- **`DevelopmentReadyTab`**: validates completeness (current requirement, solution, and mockup versions plus matching approvals), generates and stores the handoff, updates Jira, and transitions the issue. It also displays the **`Rovo_Banner`** — a Forge UI Kit `SectionMessage` with `appearance="info"` containing the text "Use Rovo to build the feature" (Req 9.7).

### Resolver layer (Forge Functions, `@forge/resolver`)

Resolver functions are the only server entry points. Each returns a typed result object. The frontend invokes them with `invoke('resolverKey', payload)`.

| Resolver key | Responsibility | Returns |
|---|---|---|
| `getIssueContext` | Read platform context + fetch issue fields via Jira REST | `{ issueId, key, project, summary, description, status }` |
| `getWorkflowState` | Load `Workflow_State` + derive next required action | `Workflow_State` + `nextAction` |
| `extractRequirement` | Run LLM extraction + validate; on success create a `Requirement_Version` | `{ versionId }` or `{ error }` |
| `saveCustomerNotes` | Persist notes on `Workflow_State` | `{ ok }` |
| `searchProductContext` | Jira (and optional Confluence) search | `{ jira[], confluence[] }` |
| `saveEvidence` | Persist selected evidence | `{ ok }` |
| `recommendApproach` | LLM recommendation + validate | `{ recommendation }` or `{ error }` |
| `generateSolution` | LLM solution + validate | `{ solutionVersionId }` or `{ error }` |
| `generatePrototype` | LLM prototype schema + validate | `{ prototypeSchema }` or `{ error }` |
| `saveSolutionVersion` | Persist edited solution as a new `Solution_Version` | `{ versionId }` |
| `recordApproval` | Record approval/change-request bound to current versions | `{ approvalId }` |
| `generateMockup` | LLM mockup generation + validate; create a `Mockup_Version` from current requirement + solution + matching approval | `{ mockupVersionId }` or `{ error }` |
| `saveMockupVersion` | Persist edited mockup as a new `Mockup_Version` | `{ versionId }` |
| `recordMockupApproval` | Record mockup approval/change-request bound to exact current `Mockup_Version` | `{ approvalId }` |
| `checkReadiness` | Completeness validation (current requirement, solution, mockup versions + matching approvals) | `{ ready, missing[] }` |
| `generateHandoff` | LLM handoff + validate + Jira comment/field update | `{ handoff }` or `{ error }` |
| `transitionToStatus` | Transition safety + execute | `{ ok }` or `{ error }` |

### Service layer (backend modules)

- **`JiraContextService`** — reads `useProductContext`/platform context for `issueId`, `key`, `project` and fetches `summary`, `description`, `status` via `@forge/api` `requestJira`. Merges into an `IssueContext`.
- **`StorageService`** — wraps `@forge/kvs` entity operations: scoped keys (`{entityPrefix}:{issueId}:{id}`), immutable writes with `keyPolicy: 'FAIL_IF_EXISTS'`, `MetadataField.CREATED_AT`, and partitioned queries by `issueId`.
- **`AiService`** — assembles prompts, calls `@forge/llm` `chat()`, extracts the text response, and hands it to the `AiValidator`.
- **`AiValidator`** — a pure module that, for each response type, parses JSON and validates against a strict schema (JSON Schema compiled with Ajv, or Zod). It also enforces the prototype security gate (allowed component types, no code/HTML). Deterministic and side-effect free.
- **`PrototypeRenderer`** (shared) — maps a validated `Prototype_Schema` to UI Kit components (also used by the `MockupUiTab` for refined UI mockups).
- **`MockupService`** — mirrors `SolutionService`: generates a refined UI mockup via `AiService` from the current `Requirement_Version`, current `Solution_Version`, and the matching approval; validates the output through `AiValidator` against the mockup schema; and persists immutable `Mockup_Version` records via `StorageService`. Mockup approval binding and drift invalidation mirror the requirement/solution approval design — validity is computed (`mockupApproval.mockupVersionId == workflowState.currentMockupVersionId`), not stored.
- **`JiraTransitionService`** — reads available transitions, matches by `to.name == Target_Status`, and executes. Never assumes fixed status names or transition IDs.
- **`ActivityService`** — appends an immutable `activity-history` record for every workflow action.

### AI validation pipeline

All AI output flows through one deterministic pipeline. No response is used or stored until the `AiValidator` accepts it.

```mermaid
flowchart TD
    P[Prompt assembled from current versions + evidence] --> LLM[forge/llm chat]
    LLM -->|text| PARSE[Parse JSON]
    PARSE -->|invalid| REJ[Reject + error]
    PARSE -->|valid JSON| VAL[AiValidator: strict schema]
    VAL -->|conforms| SEC[Security gate for prototypes]
    VAL -->|non-conforming| REJ
    SEC -->|no code/HTML| OK[Accept + use]
    SEC -->|code/HTML present| REJ
    REJ -->|side-effect free| NOSTORE[No records stored, Workflow_State unchanged]
    OK --> USE[Create version / store / render]
```

## Data Models

All records are stored in the Forge Custom Entity Store and scoped by `issueId`. Forge storage is per-installation isolated by the platform; the `issueId` partition provides cross-issue isolation within an installation. Each record's logical `Installation_Context` is therefore `{ issueId, installationId }`, where the installation scoping is provided by the platform and `issueId` is carried as a stored attribute and partition key.

Two write policies are used:
- **Immutable entities** (`requirement-version`, `solution-version`, `mockup-version`, `approval`, `mockup-approval`, `activity-history`) use `keyPolicy: 'FAIL_IF_EXISTS'` so a key is written once and can never be overwritten. This is the enforcement mechanism for version immutability (Requirements 3, 6, 8, 7).
- **Mutable singleton** (`workflow-state`) uses `OVERRIDE` (one record per issue, updated in place).

### Custom Entity Store schema (manifest.yml)

```yaml
app:
  storage:
    entities:
      - name: workflow-state
        attributes:
          issueId: { type: string }
          status: { type: string }
          activeTab: { type: string }
          currentRequirementVersionId: { type: string }
          currentSolutionVersionId: { type: string }
          currentApprovalId: { type: string }
          currentMockupVersionId: { type: string }
          currentMockupApprovalId: { type: string }
          customerNotes: { type: string }
          selectedEvidence: { type: any }
          completedSteps: { type: any }
          updatedAt: { type: integer }
        indexes:
          - name: by-issue
            partition: [issueId]
            range: [updatedAt]

      - name: requirement-version
        attributes:
          issueId: { type: string }
          versionId: { type: string }
          createdAt: { type: integer }
          createdBy: { type: string }
          content: { type: any }        # structured requirement (validated)
          customerNotes: { type: string }
          issueSnapshot: { type: any }  # summary/description/status at extraction
        indexes:
          - name: by-issue
            partition: [issueId]
            range: [createdAt]

      - name: solution-version
        attributes:
          issueId: { type: string }
          versionId: { type: string }
          createdAt: { type: integer }
          createdBy: { type: string }
          requirementVersionId: { type: string }
          description: { type: string }
          prototypeSchema: { type: any } # validated prototype tree
          contextEvidence: { type: any }
          recommendation: { type: string }
        indexes:
          - name: by-issue
            partition: [issueId]
            range: [createdAt]

      - name: approval
        attributes:
          issueId: { type: string }
          approvalId: { type: string }
          createdAt: { type: integer }
          reviewerId: { type: string }
          reviewerName: { type: string }
          decision: { type: string }     # "approved" | "change_requested"
          feedback: { type: string }
          requirementVersionId: { type: string }
          solutionVersionId: { type: string }
        indexes:
          - name: by-issue
            partition: [issueId]
            range: [createdAt]

      - name: mockup-version
        attributes:
          issueId: { type: string }
          versionId: { type: string }
          createdAt: { type: integer }
          createdBy: { type: string }
          requirementVersionId: { type: string }
          solutionVersionId: { type: string }
          mockupSchema: { type: any }    # validated UI mockup tree
          notes: { type: string }
        indexes:
          - name: by-issue
            partition: [issueId]
            range: [createdAt]

      - name: mockup-approval
        attributes:
          issueId: { type: string }
          approvalId: { type: string }
          createdAt: { type: integer }
          reviewerId: { type: string }
          reviewerName: { type: string }
          decision: { type: string }     # "approved" | "change_requested"
          feedback: { type: string }
          mockupVersionId: { type: string }
        indexes:
          - name: by-issue
            partition: [issueId]
            range: [createdAt]

      - name: activity-history
        attributes:
          issueId: { type: string }
          activityId: { type: string }
          createdAt: { type: integer }
          action: { type: string }
          actorId: { type: string }
          details: { type: any }
        indexes:
          - name: by-issue
            partition: [issueId]
            range: [createdAt]
```

This stays well within Forge limits: 7 entities (≤20), 1 named index each (≤7), ≤12 attributes each (≤50), and every object fits the 240 KiB / depth-31 budget. The schema is designed to be final (no production deletions); new attributes can be added later if needed.

### Entity relationships

```mermaid
erDiagram
    workflow-state ||--o{ requirement-version : "currentRequirementVersionId"
    workflow-state ||--o{ solution-version : "currentSolutionVersionId"
    workflow-state ||--o{ approval : "currentApprovalId"
    workflow-state ||--o{ mockup-version : "currentMockupVersionId"
    workflow-state ||--o{ mockup-approval : "currentMockupApprovalId"
    solution-version }o--|| requirement-version : "generated from"
    approval }o--|| requirement-version : "bound to exact"
    approval }o--|| solution-version : "bound to exact"
    mockup-version }o--|| requirement-version : "generated from"
    mockup-version }o--|| solution-version : "generated from"
    mockup-approval }o--|| mockup-version : "bound to exact"
    workflow-state ||--o{ activity-history : "logs actions"
    workflow-state {
        string issueId PK_partition
        string status
        string currentRequirementVersionId
        string currentSolutionVersionId
        string currentApprovalId
        string currentMockupVersionId
        string currentMockupApprovalId
    }
    requirement-version {
        string issueId PK_partition
        string versionId
        integer createdAt
        any content
    }
    solution-version {
        string issueId PK_partition
        string versionId
        integer createdAt
        string requirementVersionId
        any prototypeSchema
    }
    approval {
        string issueId PK_partition
        string approvalId
        string requirementVersionId
        string solutionVersionId
        string decision
    }
    mockup-version {
        string issueId PK_partition
        string versionId
        integer createdAt
        string requirementVersionId
        string solutionVersionId
        any mockupSchema
    }
    mockup-approval {
        string issueId PK_partition
        string approvalId
        string mockupVersionId
        string decision
    }
    activity-history {
        string issueId PK_partition
        string activityId
        integer createdAt
        string action
    }
```

### Version immutability design

- **Version identifiers** are generated server-side as UUIDs and combined into keys `rv:{issueId}:{versionId}`, `sv:{issueId}:{versionId}`, `mv:{issueId}:{versionId}`, `ap:{issueId}:{approvalId}`, `ma:{issueId}:{approvalId}`, `ah:{issueId}:{activityId}`.
- **Write-once enforcement**: immutable entities are written with `keyPolicy: 'FAIL_IF_EXISTS'`. Because the `versionId`/`approvalId`/`activityId` is unique per write, a key can only ever be created, never overwritten. Re-reading by key therefore always returns the originally stored value.
- **Creation timestamp**: `createdAt` is stored as an integer Unix timestamp (also used as the range key for ordered queries) and cross-checked against `MetadataField.CREATED_AT` from the store for auditability.
- **"Current version" pointers** live only on `workflow-state` (the sole mutable entity). Saving an edit creates a new immutable version and then updates `workflow-state.currentRequirementVersionId` / `currentSolutionVersionId` / `currentMockupVersionId`. Prior version records are never modified.

### Approval binding and drift invalidation

- An `Approval` stores the **exact** `requirementVersionId` and `solutionVersionId` it was recorded against (Requirements 7.2, 7.3).
- **Validity is computed, not stored**: an approval is valid for the current versions iff `approval.requirementVersionId == workflowState.currentRequirementVersionId` AND `approval.solutionVersionId == workflowState.currentSolutionVersionId`.
- **Drift invalidation (7.4)**: when a newer requirement or solution version is saved, the current pointer moves. No approval record is mutated; the older approvals simply fail the equality check and are excluded from the valid set. The immutable approval history is preserved for audit.

### AI response schemas (strict, enforced by AiValidator)

Each schema is a JSON Schema validated with Ajv (Zod is an acceptable alternative). Schemas are strict: `additionalProperties: false`, required fields enumerated.

- **Requirement schema** (`requirement`): `{ summary: string, goals: string[], userStories: [{ asA, iWant, soThat }], acceptanceCriteria: string[], assumptions: string[], constraints: string[] }`.
- **Recommendation schema** (`recommendation`): `{ recommendation: enum(reuse, configure, extend, new), rationale: string, evidenceRefs: string[] }`.
- **Prototype schema** (`prototype`): a recursive tree (see Interactive Prototype Rendering) constrained to allowed component types with plain-string props.
- **Mockup schema** (`mockup`): a constrained recursive UI tree using the same allowed-component set and security gate as the prototype schema. It may reuse the prototype schema definition or define a richer UI mockup tree with the same node shape (`type`/`props`/`children`). The `AiValidator` enforces it and the no-code/no-arbitrary-HTML security gate (Req 8.4, 8.6) applies identically.
- **Handoff schema** (`handoff`): `{ acceptanceCriteria: string[], implementationNotes: string, openQuestions: string[], risks: string[] }`.
- **Readiness check**: reuses the requirement + solution + mockup presence checks plus the approval-validity and mockup-approval-validity predicates.

## Interactive Prototype Rendering

The `Prototype_Schema` is a constrained, recursive node tree. The `AiValidator` enforces the structure; the `PrototypeRenderer` maps each validated node to an allowed UI Kit component. There is no raw-HTML component and the `Frame` component (which can render arbitrary HTML/CSS/JS) is explicitly disallowed, satisfying Requirements 5.5 and 5.6.

### Allowed component types and mapping

| Schema `type` | Maps to `@forge/react` | Notes |
|---|---|---|
| `text` | `Text` | plain string only |
| `heading` | `Heading` | level from `props.level` (1–4) |
| `stack` / `box` / `inline` | `Stack` / `Box` / `Inline` | layout containers for `children` |
| `button` | `Button` | display label only; no handler executes code |
| `select` | `Select` | options from `props.options` |
| `radioGroup` | `RadioGroup` | options from `props.options` |
| `checkboxGroup` | `CheckboxGroup` | options from `props.options` |
| `textField` / `textArea` | `TextField` / `TextArea` | display props only |
| `image` | `Image` | URL must be an `https` Atlassian-hosted URL |
| `lozenge` / `tag` | `Lozenge` / `Tag` | appearance from enum |
| `sectionMessage` | `SectionMessage` | appearance from enum |
| `table` | `DynamicTable` | rows/headings from `props` |
| `chart` | `BarChart` / `LineChart` / `PieChart` / `DonutChart` | variant from `props.variant` |

The schema node shape:

```json
{
  "type": "stack",
  "props": { "gap": "1" },
  "children": [
    { "type": "heading", "props": { "level": 2, "text": "Sign in" } },
    { "type": "textField", "props": { "label": "Email" } },
    { "type": "button", "props": { "label": "Continue" } }
  ]
}
```

### Security gate (5.6, 8.6)

The validator rejects a prototype or mockup before rendering if any node:
- uses a `type` not in the allowed set (including `frame`, `html`, `script`, `code`, `iframe`),
- has any prop whose string value contains HTML/markup (`<`, `</`, `javascript:`, `onerror=`, etc.),
- references an external/non-HTTPS image URL,
- or exceeds a configured max depth/size.

Rejected prototypes and mockups are discarded; no `Solution_Version` or `Mockup_Version` is stored from the rejected output and nothing is rendered.

## Jira and Confluence Context Discovery

The `ProductContextTab` runs discovery when it loads:

1. **Jira search** (4.1): `JiraContextService` issues a JQL query built from the issue summary/description (e.g. `text ~ "..." AND key != <currentKey>`) via `@forge/api` `requestJira` `POST /rest/api/3/search/jql`. Results are surfaced as selectable evidence cards.
2. **Confluence search** (4.2): only when Confluence is supported and configured (presence of the Confluence scope and a capability check). It issues a CQL query via `requestConfluence` `GET /wiki/rest/api/search?cql=...`. When not configured, the Confluence section is omitted (no error).
3. **Evidence selection** (4.3): selected Jira issues / Confluence pages are persisted on `workflow-state.selectedEvidence` (round-trip property).
4. **Build recommendation** (4.4–4.6): the `AiService` sends the selected evidence to the LLM; the `AiValidator` enforces the recommendation schema (one of `reuse`/`configure`/`extend`/`new`). Rejected recommendations are discarded with an error.

## Approval and Versioning

The `ValidationTab` displays the current requirement and solution versions together with their version identifiers (7.1). A reviewer approves or requests changes (7.2, 7.3):

- `recordApproval` writes an immutable `approval` record carrying `reviewerId`, `reviewerName`, `createdAt`, `decision`, `feedback`, and the **exact** `requirementVersionId` / `solutionVersionId` currently pointed to by `workflow-state`.
- `workflow-state.currentApprovalId` is updated to the new approval.
- If the reviewer later edits the requirement or solution, a new version is created and the pointer moves; the prior approval automatically becomes invalid by the equality check (7.4). The `DevelopmentReadyTab` requires an approval valid for the current versions (7.5).

### Mockup approval and versioning

The `MockupUiTab` mirrors the validation/approval design for the UI mockup (Req 8):

- A `Mockup_Version` is generated only after an approval valid for the current requirement and solution versions exists (8.2), and is stored immutable with `FAIL_IF_EXISTS`, linked to the `Requirement_Version` and `Solution_Version` it was generated from (8.7).
- `workflow-state.currentMockupVersionId` points to the current mockup; saving an edit creates a new `Mockup_Version` and moves the pointer, leaving prior mockup versions unchanged (8.8, 8.9).
- A `Mockup_Approval` stores the **exact** `mockupVersionId` it was recorded against (8.11, 8.12). Validity is computed, not stored: a mockup approval is valid iff `mockupApproval.mockupVersionId == workflowState.currentMockupVersionId`.
- Drift invalidation (8.13): when a newer `Mockup_Version` is saved, the pointer moves; no `Mockup_Approval` is mutated — older mockup approvals simply fail the equality check. Progression to the `DevelopmentReadyTab` requires a `Mockup_Approval` valid for the current `Mockup_Version` (8.14).

## Development Ready

The `DevelopmentReadyTab` performs a completeness check and, when it passes, generates the handoff and transitions the issue.

1. **Completeness validation** (9.1): requires a current `Requirement_Version`, a current `Solution_Version`, an approval valid for both current versions, a current `Mockup_Version`, and a `Mockup_Approval` valid for the current mockup version (completeness predicate).
2. **Handoff generation** (9.2–9.4): the `AiService` generates acceptance criteria + an implementation handoff from the current versions; the `AiValidator` validates against the handoff schema before storage. Rejected handoffs are discarded.
3. **Jira update** (9.5): the validated acceptance criteria + handoff summary are written to Jira as a comment (preferred) or relevant field via `@forge/api`.
4. **Transition** (9.6, 10): the `JiraTransitionService` transitions the issue to `READY FOR DEVELOPMENT` only when an available transition targets that status.
5. **Rovo banner** (9.7): the `DevelopmentReadyTab` displays the `Rovo_Banner` — a Forge UI Kit `SectionMessage` with `appearance="info"` containing the message "Use Rovo to build the feature".

### Transition safety flow

```mermaid
sequenceDiagram
    participant Dr as DevelopmentReadyTab
    participant Tr as JiraTransitionService
    participant Jira as Jira REST API
    participant St as StorageService
    Dr->>Tr: transitionToStatus(issueKey, "READY FOR DEVELOPMENT")
    Tr->>Jira: GET /rest/api/3/issue/{key}/transitions
    Jira-->>Tr: available transitions[]
    Tr->>Tr: find transition where to.name == "READY FOR DEVELOPMENT"
    alt transition available
        Tr->>Jira: POST /rest/api/3/issue/{key}/transitions { transition: { id } }
        Jira-->>Tr: 200
        Tr->>St: append activity record
        Tr-->>Dr: { ok }
    else transition unavailable
        Tr-->>Dr: { error: "unavailable transition" }
        Note over Tr,St: Workflow_State and all stored records unchanged
    end
```

The service matches by the transition's **target name** read from the available transitions (9.5), never by a fixed transition ID or an assumed status name, so projects with custom workflow names work without code changes.

## Error Handling

- **AI validation failure** (2.5, 4.6, 5.4, 8.5, 9.4, 11.2): invalid/non-JSON/non-conforming output is discarded; an error message identifies the failure; no `Requirement_Version`, `Solution_Version`, `Mockup_Version`, or `Approval` is created. The error is surfaced in the active tab.
- **Prototype/mockup security rejection** (5.6, 8.6): content with executable code or arbitrary HTML is rejected before rendering; the rejected prototype or mockup is not stored or rendered.
- **Unavailable transition** (10.4): if no available transition targets the mapped status, ProductFlow displays an error identifying the missing transition and preserves the current `Workflow_State`; no stored records change.
- **Partial-failure invariant** (10 invariant): a failed transition leaves the set of stored `Requirement_Version`, `Solution_Version`, `Mockup_Version`, and `Approval` records unchanged. Writes are ordered so version/approval records are created only after dependent operations (e.g. validation) succeed; transitions are attempted only after the handoff is stored and the Jira comment is written.
- **Confluence unavailable** (4.2): when Confluence is not supported/configured, the Confluence search is skipped silently rather than erroring; Jira discovery still runs.
- **LLM call failure**: `@forge/llm` errors (rate limits, moderation blocks) are caught, logged, and surfaced as an error with no state mutation.
- **Storage write conflict**: immutable writes use `FAIL_IF_EXISTS`; a collision (extremely unlikely with UUIDs) is surfaced as an error and retried with a new ID rather than overwriting.
- **Permissions**: all `@forge/api` calls use `asUser` where the action must respect the user's Jira permissions (transitions, comments) and fall back to `asApp` only where scoped by manifest permissions; missing permissions surface as a clear error rather than corrupting state.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Property reflection was performed after the prework analysis to remove redundancy: the round-trip-identity, version-growth/immutability, schema-gate, and rejection-side-effect patterns each appear for multiple requirements/entities; they are consolidated below so each remaining property provides unique validation value. The mockup version/approval lifecycle (Req 8) mirrors the requirement/solution patterns and is given its own parallel set of properties. The transition cluster (safety, name matching, logical mapping) is consolidated into a single comprehensive property, with state/record preservation on failure kept separate because it asserts a distinct failure-mode invariant. Schema gate and deterministic re-validation are merged into one property; the per-response-type gates (2.4, 4.5, 5.3, 8.4, 9.3) are subsumed. Rejection-side-effect across all response types (2.5, 4.6, 5.4, 8.5, 9.4, 11.2) is merged into one property. Customer-notes and evidence-selection round-trips are merged into one `Workflow_State` field-round-trip property.

### Property 1: Requirement version round-trip identity

For any valid requirement content, after a `Requirement_Version` is saved it SHALL be re-readable by its version identifier and SHALL equal the originally saved record, and the version identifier SHALL be unique across all saves for the issue.

**Validates: Requirements 3.1, 2.6**

### Property 2: Requirement version growth and immutability

For any existing set of `Requirement_Version` records for a Jira_Issue, saving an edited requirement SHALL increase the count of `Requirement_Version` records by exactly one, SHALL update only the current-version pointer on `Workflow_State`, and SHALL leave every previously stored `Requirement_Version` record unchanged.

**Validates: Requirements 3.2, 3.3, 2.6**

### Property 3: Solution version round-trip identity

For any valid solution content, after a `Solution_Version` is saved it SHALL be re-readable by its version identifier and SHALL equal the originally saved record, and the version identifier SHALL be unique across all saves for the issue.

**Validates: Requirements 6.1, 5.7**

### Property 4: Solution version growth and immutability

For any existing set of `Solution_Version` records for a Jira_Issue, saving an edited solution SHALL increase the count of `Solution_Version` records by exactly one, SHALL update only the current-version pointer on `Workflow_State`, and SHALL leave every previously stored `Solution_Version` record unchanged.

**Validates: Requirements 6.2, 6.3, 5.7**

### Property 5: Approval binding and round-trip

For any reviewer identity, feedback, and current requirement/solution versions, recording an approval or change request SHALL store an immutable record whose `requirementVersionId` and `solutionVersionId` equal the current version identifiers, and re-reading the record by its identifier SHALL return equal data.

**Validates: Requirements 7.2, 7.3**

### Property 6: Approval version-drift invalidation

For any approval bound to a `requirementVersionId` and `solutionVersionId`, after a newer `Requirement_Version` or `Solution_Version` is saved (moving the current pointer), the approval SHALL be excluded from the set of approvals valid for the current versions, computed as `requirementVersionId == currentRequirementVersionId AND solutionVersionId == currentSolutionVersionId`, without mutating the approval record. Development readiness SHALL require at least one approval valid for the current versions.

**Validates: Requirements 7.4, 7.5**

### Property 7: Completeness gate for development readiness

For any `Workflow_State` and stored records, development readiness SHALL be true if and only if a current `Requirement_Version` exists, a current `Solution_Version` exists, at least one approval valid for both current versions exists, a current `Mockup_Version` exists, and at least one `Mockup_Approval` valid for the current mockup version exists.

**Validates: Requirements 9.1, 8.14, 7.5**

### Property 8: AI schema gate with deterministic validation

For any response type (requirement, recommendation, prototype, mockup, handoff) and any candidate object, the `Ai_Validator` SHALL accept the candidate if and only if it conforms to the strict schema for that response type, and a candidate that is accepted SHALL be accepted again when re-validated (deterministic validation).

**Validates: Requirements 11.1, 2.4, 4.5, 5.3, 8.4, 9.3**

### Property 9: AI rejection produces no stored records

For any Forge_LLMs_API response the `Ai_Validator` rejects, no `Requirement_Version`, `Solution_Version`, `Mockup_Version`, or `Approval` record SHALL be created from the rejected response, and `Workflow_State` SHALL be unchanged by the rejection.

**Validates: Requirements 11.2, 2.5, 4.6, 5.4, 8.5, 9.4**

### Property 10: Prototype and mockup security gate

For any candidate `Prototype_Schema` or mockup tree that contains executable code or arbitrary HTML (including `frame`/`script`/`html`/`iframe`/`code` node types, markup in string props, or non-HTTPS/external image URLs), the `Ai_Validator` SHALL reject it before rendering, and no such prototype or mockup SHALL be rendered or stored.

**Validates: Requirements 5.6, 5.3, 8.6**

### Property 11: Prototype and mockup rendering structure preservation

For any valid `Prototype_Schema` or mockup tree, the renderer SHALL map every node to an allowed `@forge/react` component, preserve the node tree structure (count, nesting, types), and use no disallowed component type.

**Validates: Requirements 5.5, 5.2, 8.4**

### Property 12: Transition safety and name-based matching

For any milestone and any set of available Jira transitions, the `Jira_Transition_Service` SHALL resolve the target status from the `Logical_Mapping` for that milestone and execute a transition if and only if an available transition whose `to.name` equals that target status exists; selection SHALL match by the transition's target name read from the available transitions, never by a fixed transition ID or an assumed status name.

**Validates: Requirements 10.2, 10.3, 10.5**

### Property 13: State and record preservation on transition failure

For any `Workflow_State` and any set of available transitions that does not include a transition whose target equals the required `Target_Status`, after the transition attempt the `Workflow_State` SHALL equal the state present before the attempt, and the set of stored `Requirement_Version`, `Solution_Version`, `Mockup_Version`, and `Approval` records SHALL be unchanged.

**Validates: Requirements 10.4, 10 invariant**

### Property 14: Storage scoping and cross-issue isolation

For any set of stored records (including `Mockup_Version` and `Mockup_Approval` records) across multiple Jira issues, retrieving records for one Jira_Issue SHALL return only records whose `issueId` matches that issue, and every stored record SHALL carry the `issueId` of the session that created it (installation scoping being inherent to Forge storage).

**Validates: Requirements 12.1, 12**

### Property 15: Workflow_State field round-trip

For any customer notes string and any selected evidence set, persisting them on `Workflow_State` and then retrieving the `Workflow_State` for that issue SHALL return equal notes and equal selected evidence.

**Validates: Requirements 2.2, 4.3**

### Property 16: Issue context extraction round-trip

For any Forge platform context for a Jira issue, extracting the issue context SHALL yield the `issueId`, `key`, and `project` values present in that platform context, and the resolver-merged `summary`, `description`, and `status` SHALL equal the values fetched from the Jira REST API for that issue.

**Validates: Requirements 1.3, 1.1**

### Property 17: Mockup version round-trip identity

For any valid mockup content, after a `Mockup_Version` is saved it SHALL be re-readable by its version identifier and SHALL equal the originally saved record, and the version identifier SHALL be unique across all saves for the issue.

**Validates: Requirements 8.7, 8.10**

### Property 18: Mockup version growth and immutability

For any existing set of `Mockup_Version` records for a Jira_Issue, saving an edited mockup SHALL increase the count of `Mockup_Version` records by exactly one, SHALL update only the current-mockup-version pointer on `Workflow_State`, and SHALL leave every previously stored `Mockup_Version` record unchanged.

**Validates: Requirements 8.8, 8.9, 8.7**

### Property 19: Mockup approval binding and round-trip

For any reviewer identity, feedback, and current `Mockup_Version`, recording a mockup approval or change request SHALL store an immutable record whose `mockupVersionId` equals the current mockup version identifier, and re-reading the record by its identifier SHALL return equal data.

**Validates: Requirements 8.11, 8.12**

### Property 20: Mockup approval version-drift invalidation

For any `Mockup_Approval` bound to a `mockupVersionId`, after a newer `Mockup_Version` is saved (moving the current-mockup pointer), the `Mockup_Approval` SHALL be excluded from the set of mockup approvals valid for the current mockup version, computed as `mockupVersionId == currentMockupVersionId`, without mutating the approval record. Progression to the `DevelopmentReadyTab` SHALL require at least one `Mockup_Approval` valid for the current mockup version.

**Validates: Requirements 8.13, 8.14**

## Testing Strategy

A dual approach is used: **property-based tests** verify universal invariants over generated inputs, and **example/integration tests** verify specific scenarios, edge cases, and external-service wiring. PBT is appropriate here because the core logic — version storage/retrieval, approval binding, schema validation, transition selection, and prototype rendering — is pure logic over a large input space.

### Property-based tests (pure logic; minimum 100 iterations each)

Implemented with a PBT library for the runtime (e.g. `fast-check` for the TypeScript/Node resolver tests). Each test references its design property and is tagged `Feature: productflow-ai, Property {n}: {text}`. The Custom Entity Store is mocked in-memory for resolver PBT so tests are fast and deterministic while exercising the real key/scoping/immutability logic.

- Properties 1–4 (version round-trip + growth/immutability): generate random requirement/solution contents, perform sequences of saves, assert round-trip equality, count growth, and prior-version non-mutation.
- Property 5 (approval binding + round-trip): generate reviewer/feedback/version triples, record, re-read, assert binding equality.
- Property 6 (drift invalidation): generate version sequences and approvals, move pointers, assert the validity predicate and approval-record non-mutation.
- Properties 17–18 (mockup version round-trip + growth/immutability): same generators as 1–4 applied to `Mockup_Version` records.
- Properties 19–20 (mockup approval binding + round-trip and drift invalidation): same generators as 5–6 applied to `Mockup_Approval` records.
- Property 7 (completeness gate): generate all combinations of present/absent current requirement, solution, and mockup versions and valid/invalid approvals and mockup approvals, assert the readiness predicate.
- Properties 8–10 (schema gate, rejection side effects, prototype/mockup security gate): generate valid and invalid candidates (including code/HTML edge cases) for each response type (requirement, recommendation, prototype, mockup, handoff), assert accept/reject decisions, determinism, and that rejections create no records (including no `Mockup_Version`) and leave `Workflow_State` unchanged.
- Property 11 (rendering structure preservation): generate valid prototype and mockup trees, render, assert component-type allow-list and structural preservation.
- Properties 12–13 (transition safety + failure preservation): generate available-transition sets and targets, assert execution iff a matching transition exists, name-based selection, and that failures leave state and records (including `Mockup_Version`) unchanged.
- Property 14 (scoping/isolation): generate records across multiple issues (including `Mockup_Version` and `Mockup_Approval`), assert scoped queries return only matching records.
- Property 15 (Workflow_State field round-trip): generate notes/evidence, persist, retrieve, assert equality.
- Property 16 (context extraction): generate platform contexts + mocked Jira responses, assert extraction/merge correctness.

### Example and integration tests

- **UI Kit examples** (Tabs/modal/panel rendering): mount the panel/modal/tabs and assert rendering, including the Mockup/UI tab and the `Rovo_Banner` `SectionMessage` (1.1, 1.2, 1.4, 2.1, 7.1, 8.1, 9.7).
- **Jira integration**: mock `@forge/api` `requestJira` to assert JQL search (4.1), issue-field fetch (1.3), transition discovery + execution (10.1, 9.6), and comment/field write (9.5).
- **Confluence integration**: assert CQL search runs when configured and is skipped when not (4.2).
- **LLM integration**: mock `@forge/llm` `chat()` to assert prompt assembly and that the pipeline validates before use, including mockup generation (2.3, 4.4, 5.1, 5.2, 8.3, 9.2, 11.3).
- **Smoke/static checks**: manifest asserts `@forge/react`, `@forge/resolver`, `@forge/kvs` entities, `@forge/api`, `@forge/llm`, `render: native`, `viewportSize: large`, and the `llm` module; assert no external AI/DB/hosting/router dependencies and no Jira create-issue calls (11.4, 12.4, 13.1–13.8).

### Vertical-slice build order

Slices are ordered so each delivers a working, testable slice and builds on the previous one. The Custom Entity Store schema is declared in slice 1 (it cannot be changed in production later), but populated progressively.

- **Slice 1 — App shell & Jira entry (Req 1, 13):** Forge app scaffold, `manifest.yml` with `jira:issuePanel`, `jira:issueAction` (`viewportSize: large`, `render: native`), `llm` module, storage entities (including `mockup-version` and `mockup-approval`), scopes; `JiraContextService` reading platform context + Jira fields; `Workflow_Modal` with the six `Tabs`. Verify: panel shows state, action opens large modal with six tabs.
- **Slice 2 — Requirement tab & AI validation (Req 2, 3, 11):** `AiService` + `AiValidator` with the requirement schema; `extractRequirement` creates an immutable `Requirement_Version` via `FAIL_IF_EXISTS`; `saveCustomerNotes`. Verify: round-trip, growth, immutability, schema-gate, rejection-side-effect properties.
- **Slice 3 — Storage & Workflow_State (Req 12, 3):** `StorageService` with scoped keys, `MetadataField.CREATED_AT`, partitioned queries; `Workflow_State` pointer management (requirement, solution, mockup, and approval pointers); `ActivityService` append-only log. Verify: scoping/isolation, field round-trip, append-only history.
- **Slice 4 — Product context discovery (Req 4):** Jira JQL search; conditional Confluence CQL search; evidence selection persistence; recommendation schema validation. Verify: recommendation schema gate, evidence round-trip, Confluence conditional skip.
- **Slice 5 — Solution & prototype (Req 5, 6):** Solution generation + validation; prototype schema generation + security gate; `PrototypeRenderer` mapping; immutable `Solution_Version`. Verify: solution round-trip/growth/immutability, security gate, structure preservation.
- **Slice 6 — Validation & approvals (Req 7):** `recordApproval` bound to exact current versions; validity predicate; drift invalidation via pointer comparison. Verify: approval binding round-trip, drift invalidation, completeness predicate.
- **Slice 7 — Mockup/UI & mockup approval (Req 8, 9.7):** `MockupService` + mockup schema + security gate; `generateMockup` creates an immutable `Mockup_Version` linked to the current requirement + solution versions and gated on a matching approval; `recordMockupApproval` bound to the exact current `Mockup_Version`; mockup drift invalidation via pointer comparison; `Rovo_Banner` `SectionMessage` (appearance info, "Use Rovo to build the feature") on the `DevelopmentReadyTab`. Verify: mockup round-trip/growth/immutability, mockup security gate, mockup approval binding round-trip, mockup drift invalidation, Rovo banner renders.
- **Slice 8 — Development Ready & transition safety (Req 9, 10):** Completeness gate (current requirement, solution, mockup versions + matching approvals); handoff generation + validation; Jira comment/field update; `JiraTransitionService` (discover → match by name → execute). Verify: transition safety, name-based matching, state/record preservation on failure.
- **Slice 9 — End-to-end polish (Req 10, 12):** `Logical_Mapping` milestone transitions (IN PROGRESS / IN REVIEW / READY FOR DEVELOPMENT), activity history on every action, error handling hardening, `JIRA_ISSUE_CHANGED` refresh. Verify: end-to-end workflow from open to transition, full property suite green.
