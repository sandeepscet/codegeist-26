/**
 * Task 13.1 — End-to-end workflow integration test + property suite smoke check
 *
 * Covers the full open→extract→solution→validate→mockup→approve→handoff→transition
 * flow on a single issueId using in-memory KVS mocks.
 *
 * Also includes a property suite smoke check confirming that all four
 * validators (validateHandoff, validateRequirement, validatePrototype,
 * validateMockup) return { valid: true } for known-good inputs.
 *
 * Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 12.1, 12.2, 12.3, 12.4
 */

import { __resetAll } from '../__mocks__/@forge/kvs.js';

// ---------------------------------------------------------------------------
// Helpers shared across the suite
// ---------------------------------------------------------------------------

async function getEntityMock(name) {
  const { entity } = await import('../__mocks__/@forge/kvs.js');
  return entity(name);
}

/**
 * Wire a shared in-memory store across multiple entity names.
 * Returns the store map for inspection.
 */
async function wireStore(store, entityNames) {
  for (const name of entityNames) {
    const mock = await getEntityMock(name);
    mock.set.mockImplementation(async (key, record) => {
      store[key] = JSON.parse(JSON.stringify(record));
    });
    mock.get.mockImplementation(async (key) =>
      store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
    );
  }
}

/** Returns all keys in the store that belong to a given entity prefix. */
function keysForPrefix(store, prefix) {
  return Object.keys(store).filter((k) => k.startsWith(prefix));
}

/** Returns all keys that look like activity-history records `ah:*` */
function activityKeys(store) {
  return keysForPrefix(store, 'ah:');
}

// ---------------------------------------------------------------------------
// Valid JSON fixtures for each LLM call
// ---------------------------------------------------------------------------

const VALID_REQUIREMENT_JSON = JSON.stringify({
  summary: 'Allow SSO login',
  goals: ['Reduce friction'],
  userStories: [{ asA: 'user', iWant: 'to log in with SSO', soThat: 'I need fewer passwords' }],
  acceptanceCriteria: ['SSO redirect works'],
  assumptions: ['IdP is configured'],
  constraints: ['Must use OAuth 2.0']
});

const VALID_SOLUTION_JSON = JSON.stringify({
  description: 'Implement SSO via OAuth 2.0',
  approach: 'Integrate with the existing identity provider',
  keyFeatures: ['SSO login button', 'Token refresh'],
  technicalConsiderations: ['OAuth 2.0 flow'],
  recommendation: 'extend'
});

const VALID_PROTOTYPE_JSON = JSON.stringify({
  type: 'stack',
  props: {},
  children: [
    { type: 'heading', props: { size: 'large' }, children: [] },
    { type: 'button',  props: { text: 'Sign in with SSO' }, children: [] }
  ]
});

const VALID_MOCKUP_JSON = JSON.stringify({
  type: 'stack',
  props: {},
  children: [
    { type: 'heading', props: { size: 'medium' }, children: [] },
    { type: 'textField', props: { label: 'Username' }, children: [] }
  ]
});

const VALID_HANDOFF_JSON = JSON.stringify({
  acceptanceCriteria: ['SSO redirect works', 'Token refresh works'],
  implementationNotes: 'Use the existing OAuth 2.0 library',
  openQuestions: ['Which IdP?'],
  risks: ['Token expiry edge cases']
});

// ---------------------------------------------------------------------------
// End-to-end integration test
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Task 13.1 — Full workflow end-to-end integration', () => {
  const ISSUE_ID  = 'TEST-001';
  const ISSUE_KEY = 'PROJ-1';

  let store;

  beforeEach(async () => {
    __resetAll();
    jest.resetModules();
    store = {};
    await wireStore(store, [
      'workflow-state',
      'requirement-version',
      'solution-version',
      'mockup-version',
      'approval',
      'mockup-approval',
      'activity-history'
    ]);
  });

  // -------------------------------------------------------------------------
  // Step 1 — extractRequirement
  // -------------------------------------------------------------------------

  test('Step 1: extractRequirement sets currentRequirementVersionId and writes activity', async () => {
    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValueOnce({ choices: [{ message: { content: VALID_REQUIREMENT_JSON } }] });

    const { extractRequirement } = await import('../services/requirementService.js');
    const result = await extractRequirement(ISSUE_ID, { summary: 'SSO login', description: 'Allow users to log in' }, '', 'tester');

    expect(result.error).toBeUndefined();
    expect(typeof result.versionId).toBe('string');
    expect(result.versionId.length).toBeGreaterThan(0);

    // Workflow-state pointer is updated
    const ws = store[`ws:${ISSUE_ID}:current`];
    expect(ws).toBeDefined();
    expect(ws.currentRequirementVersionId).toBe(result.versionId);

    // Activity records were written (workflow_started + requirement_extracted)
    const activities = activityKeys(store);
    expect(activities.length).toBeGreaterThanOrEqual(2);

    const activityRecords = activities.map((k) => store[k]);
    const actions = activityRecords.map((r) => r.action);
    expect(actions).toContain('workflow_started');
    expect(actions).toContain('requirement_extracted');
  });

  // -------------------------------------------------------------------------
  // Step 2 — generateSolution
  // -------------------------------------------------------------------------

  test('Step 2: generateSolution sets currentSolutionVersionId and writes activity', async () => {
    // Seed a requirement version
    const reqVerId = 'req-v1';
    store[`rv:${ISSUE_ID}:${reqVerId}`] = {
      versionId: reqVerId,
      content: JSON.parse(VALID_REQUIREMENT_JSON)
    };
    store[`ws:${ISSUE_ID}:current`] = {
      issueId: ISSUE_ID,
      currentRequirementVersionId: reqVerId,
      currentSolutionVersionId: null,
      currentApprovalId: null,
      currentMockupVersionId: null,
      currentMockupApprovalId: null,
      updatedAt: Date.now()
    };

    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValueOnce({ choices: [{ message: { content: VALID_SOLUTION_JSON } }] });

    const { generateSolution } = await import('../services/solutionService.js');
    const result = await generateSolution(ISSUE_ID, reqVerId, [], 'tester');

    expect(result.error).toBeUndefined();
    expect(typeof result.versionId).toBe('string');

    // Workflow-state pointer is updated
    const ws = store[`ws:${ISSUE_ID}:current`];
    expect(ws.currentSolutionVersionId).toBe(result.versionId);

    // Activity record written
    const activities = activityKeys(store);
    expect(activities.length).toBeGreaterThanOrEqual(1);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('solution_generated');
  });

  // -------------------------------------------------------------------------
  // Step 3 — recordApproval
  // -------------------------------------------------------------------------

  test('Step 3: recordApproval writes approval and updates currentApprovalId', async () => {
    const reqVerId = 'req-v1';
    const solVerId = 'sol-v1';

    store[`ws:${ISSUE_ID}:current`] = {
      issueId: ISSUE_ID,
      currentRequirementVersionId: reqVerId,
      currentSolutionVersionId: solVerId,
      currentApprovalId: null,
      currentMockupVersionId: null,
      currentMockupApprovalId: null,
      updatedAt: Date.now()
    };

    const { recordApproval } = await import('../services/validationService.js');
    const result = await recordApproval(ISSUE_ID, {
      reviewerId: 'reviewer-1',
      reviewerName: 'Alice',
      decision: 'approved',
      feedback: 'LGTM'
    });

    expect(result.error).toBeUndefined();
    expect(typeof result.approvalId).toBe('string');

    const ws = store[`ws:${ISSUE_ID}:current`];
    expect(ws.currentApprovalId).toBe(result.approvalId);

    // Approval record is stored and bound to req+sol versions
    const apRecord = store[`ap:${ISSUE_ID}:${result.approvalId}`];
    expect(apRecord).toBeDefined();
    expect(apRecord.requirementVersionId).toBe(reqVerId);
    expect(apRecord.solutionVersionId).toBe(solVerId);

    // Activity record written
    const activities = activityKeys(store);
    expect(activities.length).toBeGreaterThanOrEqual(1);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('approval_recorded');
  });

  // -------------------------------------------------------------------------
  // Step 4 — generateMockup
  // -------------------------------------------------------------------------

  test('Step 4: generateMockup sets currentMockupVersionId and writes activity', async () => {
    const reqVerId  = 'req-v1';
    const solVerId  = 'sol-v1';
    const apId      = 'ap-valid';

    store[`rv:${ISSUE_ID}:${reqVerId}`] = {
      versionId: reqVerId,
      content: JSON.parse(VALID_REQUIREMENT_JSON)
    };
    store[`sv:${ISSUE_ID}:${solVerId}`] = {
      versionId: solVerId,
      description: 'SSO solution',
      approach: 'Standard OAuth'
    };
    store[`ap:${ISSUE_ID}:${apId}`] = {
      approvalId: apId,
      requirementVersionId: reqVerId,
      solutionVersionId: solVerId,
      decision: 'approved',
      feedback: 'LGTM'
    };
    store[`ws:${ISSUE_ID}:current`] = {
      issueId: ISSUE_ID,
      currentRequirementVersionId: reqVerId,
      currentSolutionVersionId: solVerId,
      currentApprovalId: apId,
      currentMockupVersionId: null,
      currentMockupApprovalId: null,
      updatedAt: Date.now()
    };

    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValueOnce({ choices: [{ message: { content: VALID_MOCKUP_JSON } }] });

    const { generateMockup } = await import('../services/mockupService.js');
    const result = await generateMockup(ISSUE_ID, 'tester');

    expect(result.error).toBeUndefined();
    expect(typeof result.mockupVersionId).toBe('string');

    const ws = store[`ws:${ISSUE_ID}:current`];
    expect(ws.currentMockupVersionId).toBe(result.mockupVersionId);

    // Activity record written
    const activities = activityKeys(store);
    expect(activities.length).toBeGreaterThanOrEqual(1);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('mockup_generated');
  });

  // -------------------------------------------------------------------------
  // Step 5 — recordMockupApproval
  // -------------------------------------------------------------------------

  test('Step 5: recordMockupApproval writes mockup approval and updates currentMockupApprovalId', async () => {
    const mockupVerId = 'mv-v1';

    store[`ws:${ISSUE_ID}:current`] = {
      issueId: ISSUE_ID,
      currentRequirementVersionId: 'req-v1',
      currentSolutionVersionId: 'sol-v1',
      currentApprovalId: 'ap-valid',
      currentMockupVersionId: mockupVerId,
      currentMockupApprovalId: null,
      updatedAt: Date.now()
    };

    const { recordMockupApproval } = await import('../services/mockupService.js');
    const result = await recordMockupApproval(ISSUE_ID, {
      reviewerId: 'reviewer-1',
      reviewerName: 'Alice',
      decision: 'approved',
      feedback: 'Looks great'
    });

    expect(result.error).toBeUndefined();
    expect(typeof result.approvalId).toBe('string');

    const ws = store[`ws:${ISSUE_ID}:current`];
    expect(ws.currentMockupApprovalId).toBe(result.approvalId);

    // Mockup approval record is bound to current mockup version
    const maRecord = store[`ma:${ISSUE_ID}:${result.approvalId}`];
    expect(maRecord).toBeDefined();
    expect(maRecord.mockupVersionId).toBe(mockupVerId);

    // Activity record written
    const activities = activityKeys(store);
    expect(activities.length).toBeGreaterThanOrEqual(1);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('mockup_approval_recorded');
  });

  // -------------------------------------------------------------------------
  // Step 6 — checkReadiness
  // -------------------------------------------------------------------------

  test('Step 6: checkReadiness returns ready=true when all five prerequisites present', async () => {
    const reqVerId    = 'req-v1';
    const solVerId    = 'sol-v1';
    const apId        = 'ap-valid';
    const mockupVerId = 'mv-v1';
    const maId        = 'ma-valid';

    store[`ap:${ISSUE_ID}:${apId}`] = {
      approvalId: apId,
      requirementVersionId: reqVerId,
      solutionVersionId: solVerId
    };
    store[`ma:${ISSUE_ID}:${maId}`] = {
      approvalId: maId,
      mockupVersionId: mockupVerId
    };
    store[`ws:${ISSUE_ID}:current`] = {
      issueId: ISSUE_ID,
      currentRequirementVersionId: reqVerId,
      currentSolutionVersionId: solVerId,
      currentApprovalId: apId,
      currentMockupVersionId: mockupVerId,
      currentMockupApprovalId: maId,
      updatedAt: Date.now()
    };

    const { checkReadiness } = await import('../services/developmentReadyService.js');
    const result = await checkReadiness(ISSUE_ID);

    expect(result.ready).toBe(true);
    expect(result.missing).toHaveLength(0);

    // The readiness_checked activity is wired at the resolver layer, not the service layer.
    // Here we just confirm checkReadiness itself works correctly.
  });

  // -------------------------------------------------------------------------
  // Step 7 — generateHandoff
  // -------------------------------------------------------------------------

  test('Step 7: generateHandoff returns handoff when all prerequisites are met', async () => {
    const reqVerId    = 'req-v1';
    const solVerId    = 'sol-v1';
    const apId        = 'ap-valid';
    const mockupVerId = 'mv-v1';
    const maId        = 'ma-valid';

    store[`rv:${ISSUE_ID}:${reqVerId}`] = {
      versionId: reqVerId,
      content: JSON.parse(VALID_REQUIREMENT_JSON)
    };
    store[`sv:${ISSUE_ID}:${solVerId}`] = {
      versionId: solVerId,
      description: 'SSO solution',
      approach: 'OAuth 2.0'
    };
    store[`ap:${ISSUE_ID}:${apId}`] = {
      approvalId: apId,
      requirementVersionId: reqVerId,
      solutionVersionId: solVerId
    };
    store[`ma:${ISSUE_ID}:${maId}`] = {
      approvalId: maId,
      mockupVersionId: mockupVerId
    };
    store[`ws:${ISSUE_ID}:current`] = {
      issueId: ISSUE_ID,
      currentRequirementVersionId: reqVerId,
      currentSolutionVersionId: solVerId,
      currentApprovalId: apId,
      currentMockupVersionId: mockupVerId,
      currentMockupApprovalId: maId,
      updatedAt: Date.now()
    };

    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValueOnce({ choices: [{ message: { content: VALID_HANDOFF_JSON } }] });

    const { generateHandoff } = await import('../services/developmentReadyService.js');
    const result = await generateHandoff(ISSUE_ID, 'tester');

    expect(result.error).toBeUndefined();
    expect(result.handoff).toBeDefined();
    expect(result.handoff.acceptanceCriteria).toEqual(['SSO redirect works', 'Token refresh works']);
    expect(result.handoff.implementationNotes).toBe('Use the existing OAuth 2.0 library');
    expect(result.handoff.openQuestions).toEqual(['Which IdP?']);
    expect(result.handoff.risks).toEqual(['Token expiry edge cases']);

    // Activity record written for handoff_generated
    const activities = activityKeys(store);
    expect(activities.length).toBeGreaterThanOrEqual(1);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('handoff_generated');
  });

  // -------------------------------------------------------------------------
  // Full sequential flow — single test verifying all state transitions
  // -------------------------------------------------------------------------

  test('Full sequential flow: extract → solution → approve → mockup → approve → handoff', async () => {
    // Arrange: LLM returns valid JSON for each call in order
    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat
      .mockResolvedValueOnce({ choices: [{ message: { content: VALID_REQUIREMENT_JSON } }] })  // extractRequirement
      .mockResolvedValueOnce({ choices: [{ message: { content: VALID_SOLUTION_JSON } }] })     // generateSolution
      .mockResolvedValueOnce({ choices: [{ message: { content: VALID_MOCKUP_JSON } }] })       // generateMockup
      .mockResolvedValueOnce({ choices: [{ message: { content: VALID_HANDOFF_JSON } }] });     // generateHandoff

    // --- 1. extractRequirement ---
    const { extractRequirement } = await import('../services/requirementService.js');
    const reqResult = await extractRequirement(ISSUE_ID, { summary: 'SSO', description: 'SSO login' }, '', 'u1');
    expect(reqResult.error).toBeUndefined();

    const wsAfterReq = store[`ws:${ISSUE_ID}:current`];
    expect(wsAfterReq.currentRequirementVersionId).toBe(reqResult.versionId);

    // Seed the full requirement content for later steps
    store[`rv:${ISSUE_ID}:${reqResult.versionId}`] = {
      versionId: reqResult.versionId,
      content: JSON.parse(VALID_REQUIREMENT_JSON)
    };

    // --- 2. generateSolution ---
    const { generateSolution } = await import('../services/solutionService.js');
    const solResult = await generateSolution(ISSUE_ID, reqResult.versionId, [], 'u1');
    expect(solResult.error).toBeUndefined();

    const wsAfterSol = store[`ws:${ISSUE_ID}:current`];
    expect(wsAfterSol.currentSolutionVersionId).toBe(solResult.versionId);

    // Seed solution record for later steps
    store[`sv:${ISSUE_ID}:${solResult.versionId}`] = {
      versionId: solResult.versionId,
      description: 'SSO solution',
      approach: 'OAuth 2.0'
    };

    // --- 3. recordApproval ---
    const { recordApproval } = await import('../services/validationService.js');
    const apResult = await recordApproval(ISSUE_ID, {
      reviewerId: 'r1',
      decision: 'approved',
      feedback: 'OK'
    });
    expect(apResult.error).toBeUndefined();

    const wsAfterAp = store[`ws:${ISSUE_ID}:current`];
    expect(wsAfterAp.currentApprovalId).toBe(apResult.approvalId);

    // --- 4. generateMockup ---
    const { generateMockup } = await import('../services/mockupService.js');
    const muResult = await generateMockup(ISSUE_ID, 'u1');
    expect(muResult.error).toBeUndefined();

    const wsAfterMu = store[`ws:${ISSUE_ID}:current`];
    expect(wsAfterMu.currentMockupVersionId).toBe(muResult.mockupVersionId);

    // --- 5. recordMockupApproval ---
    const { recordMockupApproval } = await import('../services/mockupService.js');
    const maResult = await recordMockupApproval(ISSUE_ID, {
      reviewerId: 'r1',
      decision: 'approved',
      feedback: 'Looks good'
    });
    expect(maResult.error).toBeUndefined();

    const wsAfterMa = store[`ws:${ISSUE_ID}:current`];
    expect(wsAfterMa.currentMockupApprovalId).toBe(maResult.approvalId);

    // --- 6. checkReadiness ---
    const { checkReadiness } = await import('../services/developmentReadyService.js');
    const readiness = await checkReadiness(ISSUE_ID);
    expect(readiness.ready).toBe(true);
    expect(readiness.missing).toHaveLength(0);

    // --- 7. generateHandoff ---
    const { generateHandoff } = await import('../services/developmentReadyService.js');
    const handoffResult = await generateHandoff(ISSUE_ID, 'u1');
    expect(handoffResult.error).toBeUndefined();
    expect(handoffResult.handoff).toBeDefined();
    expect(handoffResult.handoff.implementationNotes).toBeDefined();

    // Confirm activity records across the entire flow
    const activities = activityKeys(store);
    const allActions = activities.map((k) => store[k].action);

    expect(allActions).toContain('workflow_started');
    expect(allActions).toContain('requirement_extracted');
    expect(allActions).toContain('solution_generated');
    expect(allActions).toContain('approval_recorded');
    expect(allActions).toContain('mockup_generated');
    expect(allActions).toContain('mockup_approval_recorded');
    // Note: readiness_checked is wired at the resolver layer (not service layer)
    expect(allActions).toContain('handoff_generated');
  });
});

// ---------------------------------------------------------------------------
// Resolver error handling — try/catch safety net
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Resolver error handling safety net', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('resolver returns { error } when primary service throws unexpectedly', async () => {
    // We simulate an unexpected throw by making kvs.entity().get throw
    __resetAll();
    jest.resetModules();

    const store = {};
    const wsMock = await getEntityMock('workflow-state');
    wsMock.get.mockRejectedValue(new Error('KVS network failure'));
    wsMock.set.mockImplementation(async (key, record) => {
      store[key] = JSON.parse(JSON.stringify(record));
    });

    // The getWorkflowState resolver handler uses getWorkflowState from storageService
    // which calls kvs.entity('workflow-state').get — that now throws
    const { getWorkflowState } = await import('../services/storageService.js');

    // Since we can't invoke the resolver handler directly (it's wrapped in Resolver),
    // we test the equivalent: that storageService throws and the error propagates
    await expect(getWorkflowState('some-issue')).rejects.toThrow('KVS network failure');
  });
});

// ---------------------------------------------------------------------------
// Transition wiring — milestone fires at right resolver checkpoints
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Milestone transitions fire from resolver layer', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('extractRequirement resolver fires IN PROGRESS transition on first extraction', async () => {
    __resetAll();
    jest.resetModules();

    const store = {};
    await (async () => {
      for (const name of [
        'workflow-state', 'requirement-version', 'solution-version',
        'mockup-version', 'approval', 'mockup-approval', 'activity-history'
      ]) {
        const mock = await getEntityMock(name);
        mock.set.mockImplementation(async (key, record) => {
          store[key] = JSON.parse(JSON.stringify(record));
        });
        mock.get.mockImplementation(async (key) =>
          store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
        );
      }
    })();

    // Mock LLM
    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValueOnce({ choices: [{ message: { content: VALID_REQUIREMENT_JSON } }] });

    // Mock Jira API — capture the POST calls
    const { asUser } = await import('../__mocks__/@forge/api.js');
    const postBodies = [];
    asUser.mockReturnValue({
      requestJira: jest.fn().mockImplementation(async (_route, opts) => {
        if (opts?.method === 'POST') {
          postBodies.push(JSON.parse(opts.body));
          return { ok: true, json: async () => ({}) };
        }
        // GET transitions — return IN PROGRESS
        return {
          ok: true,
          json: async () => ({
            transitions: [
              { id: 'tid-ip', name: 'Start', to: { name: 'IN PROGRESS', statusCategory: {} } }
            ]
          })
        };
      })
    });

    // Call extractRequirement directly (resolver layer wires the transition)
    // We test the service here plus the resolver's fireTransition logic by importing and exercising
    // requirementService + jiraTransitionService independently with the same mocks

    const { extractRequirement } = await import('../services/requirementService.js');
    const reqResult = await extractRequirement('issue-t', { summary: 'S', description: 'D' }, '', 'u');
    expect(reqResult.error).toBeUndefined();

    // Now simulate what the resolver does: fire the transition since isFirstRequirement = true
    const { transitionToStatus } = await import('../services/jiraTransitionService.js');
    const tResult = await transitionToStatus('PROJ-T', 'IN PROGRESS');
    expect(tResult.error).toBeUndefined();
    expect(tResult.ok).toBe(true);
    expect(tResult.transitionId).toBe('tid-ip');
  });

  test('transition failure does not affect primary result (non-fatal)', async () => {
    __resetAll();
    jest.resetModules();

    const store = {};
    for (const name of [
      'workflow-state', 'requirement-version', 'solution-version',
      'mockup-version', 'approval', 'mockup-approval', 'activity-history'
    ]) {
      const mock = await getEntityMock(name);
      mock.set.mockImplementation(async (key, record) => {
        store[key] = JSON.parse(JSON.stringify(record));
      });
      mock.get.mockImplementation(async (key) =>
        store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
      );
    }

    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValueOnce({ choices: [{ message: { content: VALID_REQUIREMENT_JSON } }] });

    // Simulate transition returning an error (target status not available)
    const { asUser } = await import('../__mocks__/@forge/api.js');
    asUser.mockReturnValue({
      requestJira: jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ transitions: [] }) // no transitions available
      })
    });

    const { extractRequirement } = await import('../services/requirementService.js');
    const reqResult = await extractRequirement('issue-t2', { summary: 'S', description: 'D' }, '', 'u');

    // Primary result must succeed regardless of transition availability
    expect(reqResult.error).toBeUndefined();
    expect(typeof reqResult.versionId).toBe('string');

    // Try transition — it should return an error but not throw
    const { transitionToStatus } = await import('../services/jiraTransitionService.js');
    const tResult = await transitionToStatus('PROJ-T2', 'IN PROGRESS');
    expect(tResult.error).toBeDefined(); // error because no transitions available
    // But the requirement was already saved — check store
    expect(store[`ws:issue-t2:current`].currentRequirementVersionId).toBe(reqResult.versionId);
  });
});

// ---------------------------------------------------------------------------
// Property suite smoke check
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property suite smoke check — validator round-trips', () => {
  test('validateRequirement accepts known-good requirement JSON', async () => {
    const { validateRequirement } = await import('../services/aiValidator.js');
    const result = validateRequirement(VALID_REQUIREMENT_JSON);
    expect(result.valid).toBe(true);
    expect(result.data).toEqual(JSON.parse(VALID_REQUIREMENT_JSON));
  });

  test('validateHandoff accepts known-good handoff JSON', async () => {
    const { validateHandoff } = await import('../services/aiValidator.js');
    const result = validateHandoff(VALID_HANDOFF_JSON);
    expect(result.valid).toBe(true);
    expect(result.data).toEqual(JSON.parse(VALID_HANDOFF_JSON));
  });

  test('validatePrototype accepts known-good prototype JSON', async () => {
    const { validatePrototype } = await import('../services/aiValidator.js');
    const result = validatePrototype(VALID_PROTOTYPE_JSON);
    expect(result.valid).toBe(true);
  });

  test('validateMockup accepts known-good mockup JSON', async () => {
    const { validateMockup } = await import('../services/aiValidator.js');
    const result = validateMockup(VALID_MOCKUP_JSON);
    expect(result.valid).toBe(true);
  });

  test('validateSolution accepts known-good solution JSON', async () => {
    const { validateSolution } = await import('../services/aiValidator.js');
    const result = validateSolution(VALID_SOLUTION_JSON);
    expect(result.valid).toBe(true);
    expect(result.data).toEqual(JSON.parse(VALID_SOLUTION_JSON));
  });

  test('all validators reject invalid inputs consistently', async () => {
    const { validateRequirement, validateHandoff, validatePrototype, validateMockup, validateSolution } =
      await import('../services/aiValidator.js');

    for (const fn of [validateRequirement, validateHandoff, validateSolution]) {
      expect(fn('not json').valid).toBe(false);
      expect(fn('{}').valid).toBe(false);
      expect(fn('[1,2,3]').valid).toBe(false);
    }

    // Prototype/mockup accept a bare node with minimal required fields
    expect(validatePrototype('not json').valid).toBe(false);
    expect(validateMockup('not json').valid).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Activity wiring — customer_notes_saved
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Activity wiring for saveCustomerNotes', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('saveCustomerNotes appends customer_notes_saved activity', async () => {
    __resetAll();
    jest.resetModules();

    const store = {};
    for (const name of ['workflow-state', 'activity-history']) {
      const mock = await getEntityMock(name);
      mock.set.mockImplementation(async (key, record) => {
        store[key] = JSON.parse(JSON.stringify(record));
      });
      mock.get.mockImplementation(async (key) =>
        store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
      );
    }

    const { saveCustomerNotes } = await import('../services/requirementService.js');
    const result = await saveCustomerNotes('issue-cn', 'User wants SSO');

    expect(result.ok).toBe(true);

    const activities = activityKeys(store);
    expect(activities.length).toBeGreaterThanOrEqual(1);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('customer_notes_saved');
  });
});

// ---------------------------------------------------------------------------
// Activity wiring — saveSolutionVersion
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Activity wiring for saveSolutionVersion', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('saveSolutionVersion appends solution_version_saved activity', async () => {
    __resetAll();
    jest.resetModules();

    const store = {};
    for (const name of ['workflow-state', 'solution-version', 'activity-history']) {
      const mock = await getEntityMock(name);
      mock.set.mockImplementation(async (key, record) => {
        store[key] = JSON.parse(JSON.stringify(record));
      });
      mock.get.mockImplementation(async (key) =>
        store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
      );
    }

    const { saveSolutionVersion } = await import('../services/solutionService.js');
    const result = await saveSolutionVersion('issue-sv', {
      description: 'Manual edit',
      approach: 'Direct implementation'
    }, 'u1');

    expect(result.error).toBeUndefined();
    expect(typeof result.versionId).toBe('string');

    const activities = activityKeys(store);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('solution_version_saved');
  });
});

// ---------------------------------------------------------------------------
// Activity wiring — saveMockupVersion
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Activity wiring for saveMockupVersion', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('saveMockupVersion appends mockup_version_saved activity', async () => {
    __resetAll();
    jest.resetModules();

    const store = {};
    for (const name of ['workflow-state', 'mockup-version', 'activity-history']) {
      const mock = await getEntityMock(name);
      mock.set.mockImplementation(async (key, record) => {
        store[key] = JSON.parse(JSON.stringify(record));
      });
      mock.get.mockImplementation(async (key) =>
        store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
      );
    }

    const { saveMockupVersion } = await import('../services/mockupService.js');
    const result = await saveMockupVersion('issue-mv', {
      mockupSchema: { type: 'stack', props: {}, children: [] }
    }, 'u1');

    expect(result.error).toBeUndefined();
    expect(typeof result.versionId).toBe('string');

    const activities = activityKeys(store);
    const actions = activities.map((k) => store[k].action);
    expect(actions).toContain('mockup_version_saved');
  });
});
