# ProductFlow Installation and Deployment Guide

## Prerequisites

- Node.js 22
- npm
- Atlassian Forge CLI access
- Administrator access to approve Forge app installation and the `llm` module upgrade
- Jira permissions for reading issues, writing issue data, comments, and transitions
- Optional Confluence access for product-context discovery

## Configure the App

1. Register or create a Forge app and replace the placeholder app ID in `manifest.yml`.
2. Confirm the required Jira scopes are granted.
3. Confirm `storage:app`, the issue panel, and issue action are enabled.
4. Confirm the Confluence scope is available only if Confluence discovery is required.

## Install Dependencies

```powershell
npm install
```

## Test Locally

```powershell
npm test
npm run lint
npm run test:dependencies
```

## Forge CLI

If `forge` is not available on `PATH`, install or invoke the Atlassian Forge CLI using your environment's supported npm package setup.

Typical commands:

```powershell
forge login
forge lint
forge deploy
forge install
forge tunnel
```

Consult Atlassian's current CLI package documentation if the global command is unavailable.

## Required Forge Configuration

Before deployment:

- Replace the placeholder app ARI
- Approve the `llm` module at the required major-version upgrade step
- Verify Jira read/write scopes
- Verify the Custom Entity Store entities in `manifest.yml`
- Verify the issue action uses `viewportSize: large`
- Verify both resources use `render: native`

## Deployment

```powershell
forge deploy
forge install
```

Install the app on the target Jira site and approve the requested scopes. If the Jira workflow does not expose a transition to `READY FOR DEVELOPMENT`, ProductFlow preserves workflow state and reports that the transition is unavailable.

## Troubleshooting

### The Forge CLI is not recognized

Install the CLI for your Node/npm environment and restart the terminal. Verify with:

```powershell
forge --version
```

### LLM module deployment is blocked

A Jira or Atlassian administrator must approve the LLM module/major-version upgrade.

### Jira transition is unavailable

ProductFlow only executes transitions returned by Jira. Confirm the issue workflow contains an available transition targeting `READY FOR DEVELOPMENT` and that the user can perform it.

### Confluence search is unavailable

This is optional. Confirm the Confluence scope and site capabilities are available. Jira discovery continues when Confluence is not configured.

### Test or lint command fails

Remove partial dependencies and reinstall from the lockfile:

```powershell
npm ci
npm test
npm run lint
```
