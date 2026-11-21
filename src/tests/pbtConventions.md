# Resolver, frontend, and property-test conventions

## Organization

- `src/resolvers/` contains the Forge resolver entry point and resolver-specific service modules.
- `src/frontend/` contains UI Kit native resources (`issuePanel.jsx` and `workflowModal.jsx`).
- `src/models/` contains data shapes and pure validation helpers.
- `src/config/` contains schemas and application constants.
- `src/tests/` contains integration-oriented tests and PBT conventions.
- `src/__tests__/` contains Jest property tests.
- `src/__mocks__/` contains module mocks for Forge APIs.

## Resolver pattern

Create a `Resolver`, register named handlers with `resolver.define(...)`, and export the resolver definitions as the function handler.

Frontend resources call `invoke(resolverName, payload)`; they do not read storage or call Jira directly.

## AI pattern

Do not copy the reference app's `openai` package or `api.openai.com` fetch. ProductFlow AI calls use `@forge/llm`'s `chat()` API exclusively. Every response must be parsed and validated before use or storage.

## Property-based testing

Use `fast-check` with at least 100 iterations for each correctness property. Mock `@forge/api`, `@forge/llm`, `@forge/kvs`, and external boundaries. Keep PBT generators deterministic enough to report a reproducible failing counterexample.
