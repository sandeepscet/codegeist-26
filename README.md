# ProductFlow AI

ProductFlow is a Forge-native Jira application that turns an existing Jira issue into a guided requirement lifecycle workspace.
Submitted for hackathon https://codegeist2026.devpost.com/

## Overview

The app provides six workflow tabs:

1. Requirement
2. Product Context
3. Solution
4. Validation
5. Mockup/UI
6. Development Ready

ProductFlow uses the existing Jira issue as the source of truth. It does not create replacement epics or stories.

## Technology

- Forge UI Kit with `@forge/react`
- Forge Functions and `@forge/resolver`
- Custom Entity Store through `@forge/kvs`
- Jira APIs through `@forge/api`
- AI generation through `@forge/llm`
- Jest and `fast-check` for tests

The app does not use external databases, external AI APIs, external hosting, Express, Next.js, or external authentication.

## Project Structure

```text
src/
  config/       Application schemas and constants
  frontend/     Issue panel and workflow modal UI
  models/       Data shapes and pure models
  resolvers/    Forge resolver entry point
  services/     Jira, storage, AI, validation, and transition services
  tests/        Integration-style and convention tests
  __tests__/    Jest and property-based tests
  __mocks__/    Forge module mocks
manifest.yml    Forge modules, permissions, and entities
```

## Commands

```powershell
npm install
npm test
npm run lint
npm run test:dependencies
```

For Forge operations, install or invoke the Atlassian Forge CLI, then use:

```powershell
forge lint
forge deploy
forge install
forge tunnel
```

## Development State

The implementation includes the app shell, requirement extraction, storage and workflow state, product-context discovery, solution/prototype generation, approval handling, mockups, development readiness, Jira transitions, and tests.
