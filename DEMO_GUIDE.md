# ProductFlow AI — End-to-End Demo Guide

This guide provides reproducible sample data and a narrated walkthrough for demonstrating ProductFlow AI on a real Jira issue. The demo scenario ends with the issue transitioning to **READY FOR DEVELOPMENT**.

## Demo Environment

- Jira site: `https://codegeist2025sandip.atlassian.net/`
- Demo issue: create a test issue in a demo project and replace `PFLOW-###` below
- Target workflow status: `READY FOR DEVELOPMENT`
- Required app: ProductFlow AI installed in the demo Jira site
- Recommended role: Jira administrator or demo facilitator with transition and app permissions

## Demo Scenario: Google Sign-In for Acme Portal

### Customer Need

Acme Portal is a fictional B2B project-management product. Its customer success team reports that new customers abandon onboarding because they must create and remember another password. The client asks for a familiar **Continue with Google** option, while the security team requires safe account linking and a normal email/password fallback.

### Proposed Feature

Add **Google sign-in** to the existing Acme Portal login and registration experience that:

- Lets a user sign in or register with a Google account
- Links an existing account only when the user can prove ownership of both identities
- Preserves email/password sign-in and account recovery
- Gives clear outcomes for cancellation, denied consent, and provider errors
- Avoids creating duplicate accounts and exposes no sensitive account details

### Demo Constraints

- Keep the feature within the existing Acme Portal authentication experience.
- Treat Google as the requested identity provider; do not claim the integration is already configured.
- Keep the requirement focused on user-visible behavior and security outcomes, not implementation code.
- Confluence evidence is optional; continue with Jira evidence if Confluence is unavailable.

## Sample Customer Notes

Use the following client request in the Requirement tab. It is intentionally written like meeting notes rather than a finished specification:

```text
We are losing some trial users during signup because they have to make another password. Please add a "Continue with Google" button to our existing login and registration screens.

People should be able to use Google for a new account or to sign in to an account they already connected. We already have users with email-and-password accounts, so do not silently make a second account or attach somebody else's Google account just because the email looks similar. If someone wants to connect Google to an existing account, make them prove they control that account first.

Keep the current email/password option and password recovery. If Google sign-in is cancelled, unavailable, or denied, explain what happened and let the person try again or use the existing sign-in method. Do not show whether an email address belongs to an account on our service.

We need a clear way to disconnect Google later without locking someone out if they still have a password. We also need sign-in and account-linking activity to be auditable without storing Google passwords or unnecessary profile data.

Success means fewer signup drop-offs, no duplicate accounts caused by Google sign-in, no account takeover through unsafe linking, and no loss of access for existing users. Please keep this in the current product; do not redesign the whole authentication system.
```

## Sample Jira Evidence

The following are **demo records to create or substitute**, not verified issues in the configured Jira site. Create them in the demo project, or update the keys and URLs to match issues that actually exist. Search by `Google sign-in`, `OAuth`, or `account linking` during Product Context.

```json
[
  {
    "key": "AUTH-42",
    "summary": "Add Google sign-in to account access",
    "description": "Allow a customer to register or sign in with Google while retaining existing email and password access.",
    "status": "DONE"
  },
  {
    "key": "AUTH-57",
    "summary": "Prevent duplicate accounts during social sign-in",
    "description": "Define safe behavior when a Google identity has an email matching an existing password account; require proof before linking.",
    "status": "IN REVIEW"
  },
  {
    "key": "SEC-19",
    "summary": "Protect identity-provider callback from request forgery",
    "description": "Authentication callbacks must validate the initiating browser session and reject unsolicited or replayed responses.",
    "status": "IN REVIEW"
  }
]
```

## Sample Confluence Evidence

These are sample page titles, content, and URL shapes for the demo. The page IDs and paths are illustrative: create equivalent pages in your Confluence site and replace each URL with its real link. If you cannot create pages, paste the excerpts into Product Context as supplied evidence and say that live Confluence search was unavailable.

```json
[
  {
    "title": "Identity Provider Integration and Account Linking Standard",
    "excerpt": "Use the identity provider's verified authentication response. Never link an existing account based only on a matching email address. Require an authenticated session or equivalent proof of ownership before linking. Keep the existing sign-in method available until the user confirms the new method works.",
    "url": "https://codegeist2025sandip.atlassian.net/wiki/spaces/PLAT/pages/100000001/Identity+Provider+Integration+Standard"
  },
  {
    "title": "Authentication Privacy and Audit Guidelines",
    "excerpt": "Do not reveal whether an email address is registered. Record security-relevant sign-in and account-linking events with minimal necessary metadata. Do not store provider passwords or tokens in application logs. Provide a recovery path when an identity provider is unavailable.",
    "url": "https://codegeist2025sandip.atlassian.net/wiki/spaces/SEC/pages/100000002/Authentication+Privacy+and+Audit+Guidelines"
  }
]
```

## Demo Prompts

### 1. Requirement Tab

**Prompt:**

```text
Extract a structured requirement from the Acme Portal client request. Include a
concise problem statement, goals, explicit functional requirements, non-functional
requirements, constraints, risks, and success metrics. Keep every statement
grounded in the notes. Do not invent integrations or implementation details.
```

**Example result to look for:** Password-only signup creates onboarding friction; Google is an additional registration and sign-in option; existing-account linking requires proof of ownership, not just a matching email; password sign-in and recovery remain; cancellation and provider errors are recoverable; no account-enumeration clues or unnecessary provider data are exposed; success means fewer drop-offs, no unsafe links, and no existing users locked out.

**Narration:**

> The client starts with an outcome and a few important security concerns, not a spec. ProductFlow turns that into a reviewable requirement version while keeping the existing login experience in scope.

### 2. Product Context Tab

**Prompt:**

```text
Search Jira for `Google sign-in`, `social login`, `OAuth`, and `account linking`.
Search optional Confluence pages for identity-provider linking, authentication
privacy, and audit guidance. Recommend reuse, configure, extend, or new. Explain
the recommendation and cite only evidence actually returned or pasted into this
workflow. Treat missing sources as unavailable, not as evidence.
```

**Example result to look for:** `extend` the current authentication experience: reuse the existing login and account-recovery flows, add Google as an additional sign-in choice, and require proof of ownership before linking an existing account. Cite `AUTH-42`, `AUTH-57`, `SEC-19`, and the two Confluence pages only if those records are actually available in the demo.

**Narration:**

> This is where the demo feels grounded in a real product. We find prior Google sign-in work, a duplicate-account edge case, and security guidance before choosing whether to reuse or extend anything.

### 3. Solution Tab

**Prompt:**

```text
Design a solution for Google sign-in in Acme Portal. Keep it at product/design
level; do not provide executable code or claim Google credentials are configured.
Describe the user flow, account-linking safeguards, cancellation and provider-error
states, disconnect and recovery behavior, privacy, audit expectations, and
acceptance criteria. Preserve current email/password access. Cite the supplied
evidence where relevant.
```

**Example result to look for:** A login screen with a clearly labeled **Continue with Google** action alongside the existing method; a new account flow; an existing-account linking flow that asks the user to authenticate first; safe handling for cancellation, denied consent, and provider downtime; a disconnect option that checks another sign-in method remains; and minimal audit events. The solution should not expose whether an email is registered.

**Narration:**

> The solution is a versioned product direction, not a code dump. We can inspect the important trust boundaries before asking for a mockup.

### 4. Validation Tab

**Prompt:**

```text
Compare the current requirement and solution versions. Check Google signup and
sign-in, ownership proof for existing-account linking, duplicate prevention,
email/password fallback, disconnect and recovery, privacy, audit, and provider
failure behavior. Approve only if each requirement is covered and no unsafe
account-linking assumption remains. Otherwise identify the exact gap.
```

**Example reviewer note:** `Approved for requirement v1 and solution v1. Existing accounts are not linked by email match alone; the user must prove control of the existing account. Password sign-in and recovery remain available. Provider cancellation and failure return the user to a safe retry/fallback path.`

**Narration:**

> Approval is bound to the exact requirement and solution versions. If either version changes afterward, the previous approval becomes invalid through drift detection.

### 5. Mockup/UI Tab

**Prompt:**

```text
Generate a concise mockup of the Acme Portal login screen with a **Continue with
Google** action and the existing email/password option. Show a short privacy-aware
account-linking confirmation state and a provider-error/retry state. Use only safe
UI component types and HTTPS-hosted images. Do not use HTML, JavaScript, password
collection for Google, or unsafe links.
```

**Example result to look for:** A clean login view where Google is an additional choice, not a replacement; a separate confirmation step before linking an identity; and a recoverable error message such as “Google sign-in did not finish. Try again or use your existing sign-in method.” Avoid text that confirms whether a particular email is already registered.

**Narration:**

> ProductFlow can generate a mockup only after matching solution validation is approved. The login mockup makes account linking and recovery states concrete, and it receives a separate approval.

### 6. Development Ready Tab

**Prompt:**

```text
Generate a developer handoff for the approved Google sign-in requirement, solution,
and mockup. Include scope, user story, acceptance criteria, product-level identity
provider considerations, safe account-linking and recovery notes, privacy/audit
risks, dependencies, a validation checklist, and an unambiguous definition of done.
Do not include secrets or claim that provider credentials have been configured.
```

**Example handoff summary:** `Add Google as an optional sign-in and registration method. Preserve email/password access and recovery. Never link an existing account on email match alone. Require authenticated proof before linking, avoid account-enumeration responses, record minimal security events, and verify disconnect cannot strand the user. Test new users, existing users, cancellation, denied consent, provider outage, duplicate identity, disconnect, and recovery.`

**Narration:**

> The final handoff is available only when the current requirement, solution, and mockup all have matching approvals. ProductFlow posts a Jira comment and attempts the explicitly matched transition to READY FOR DEVELOPMENT.

## End-to-End Demo Script

### Preparation

1. Open `https://codegeist2025sandip.atlassian.net/`.
2. Create or select a visible demo issue titled `Add Google sign-in to Acme Portal` and replace `PFLOW-###` with its real key.
3. Confirm the issue has a TODO-to-READY-FOR-DEVELOPMENT transition path.
4. Open the issue and confirm the ProductFlow issue panel is visible.
5. Open the large ProductFlow modal.

### Step 1 — Requirement

1. Paste the Acme Portal client request above.
2. Click **Extract Requirement**.
3. Review the problem, goals, account-linking safeguards, constraints, and success metrics against the example result.
4. Save or confirm the generated immutable requirement version.

**Say:**

> We begin with raw customer feedback. ProductFlow converts it into a structured requirement and preserves that version instead of overwriting it.

### Step 2 — Product Context

1. Run Jira discovery using the demo project or a query for `Google sign-in`, `OAuth`, or `account linking`.
2. Review `AUTH-42`, `AUTH-57`, and `SEC-19` if those sample issues are created and discoverable.
3. Search Confluence for the sample page titles or paste their excerpts if live search is unavailable.
4. Save the evidence and request an approach recommendation.

**Say:**

> Before designing, ProductFlow checks prior work and available product knowledge. In this example we expect `extend`, but the recommendation should follow the evidence actually found.

### Step 3 — Solution

1. Generate the solution.
2. Review the login, safe linking, fallback, recovery, privacy, and acceptance criteria.
3. Confirm the solution covers new-user sign-in, existing-account linking, cancellation, recovery, and privacy.

**Say:**

> The solution is a versioned product direction, not a disposable chat response. We review its account-linking and recovery decisions before moving to the visual mockup.

### Step 4 — Validation

1. Review the requirement and solution versions side by side.
2. Record an approval with reviewer feedback.
3. Demonstrate that the approval references the exact versions.
4. Optionally change the solution and show that drift invalidates the old approval.

**Say:**

> Approval is explicit and traceable. No one can accidentally approve an old requirement and apply that approval to a newer solution.

### Step 5 — Mockup/UI

1. Generate the mockup from the approved solution.
2. Review the Google sign-in action, existing login fallback, account-linking confirmation, and provider error state.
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
- [ ] Solution saved successfully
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
2. 0:45–1:45 — show the structured Google sign-in requirement and versioning
3. 1:45–2:45 — show account-linking Jira evidence and Confluence guidance
4. 2:45–4:00 — show the solution and account-linking decisions
5. 4:00–5:00 — show security validation and drift protection
6. 5:00–6:00 — show the login mockup and its approval
7. 6:00–7:15 — show the developer handoff and Jira transition
8. 7:15–8:00 — summarize version integrity and Rovo handoff
