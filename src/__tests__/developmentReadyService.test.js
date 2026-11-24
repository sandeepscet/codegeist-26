/**
 * Property-based tests for Task 12: Development Ready tab, handoff generation,
 * and safe Jira transitions.
 *
 * Properties covered:
 *   12.1 — Property 7:  Completeness gate for development readiness
 *   12.2 — Property 12: Transition safety and name-based matching
 *   12.3 — Property 13: State and record preservation on transition failure
 *   12.4 — Property 8:  AI schema gate with deterministic validation (handoff)
 *   12.5 — Property 9:  AI rejection produces no stored records (handoff)
 */

import fc from 'fast-check';
import { __resetAll } from '../__mocks__/@forge/kvs.js';

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const issueIdArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9_-]/g, 'x') || 'issue-1');

const issueKeyArb = fc
  .string({ minLength: 1, maxLength: 10 })
  .map((s) => s.replace(/[^a-zA-Z0-9-]/g, 'x') || 'PROJ-1');

const versionIdArb = fc
  .string({ minLength: 1, maxLength: 36 })
  .map((s) => s.replace(/[^a-zA-Z0-9-]/g, 'x') || 'v-1');

const reviewerIdArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9_-]/g, 'x') || 'reviewer-1');

const statusNameArb = fc
  .string({ minLength: 1, maxLength: 30 })
  .map((s) => s.replace(/[^a-zA-Z0-9 _-]/g, 'x') || 'STATUS-1');

/** Arbitrary for a single Jira transition */
const transitionArb = fc.record({
  id: fc.string({ minLength: 1, maxLength: 10 }).map((s) => s.replace(/[^a-zA-Z0-9]/g, 'x') || 't1'),
  name: statusNameArb,
  to: fc.record({
    name: statusNameArb,
    statusCategory: fc.constant({})
  })
});

/** Array of distinct transitions (by id) */
const transitionsArb = fc
  .array(transitionArb, { minLength: 0, maxLength: 8 })
  .map((arr) => {
    const seen = new Set();
    return arr.filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  });

// ---------------------------------------------------------------------------
// KVS wiring helpers (same pattern as existing tests)
// ---------------------------------------------------------------------------

async function getEntityMock(name) {
  const { entity } = await import('../__mocks__/@forge/kvs.js');
  return entity(name);
}

function wireInMemoryStore(store, ...entityNames) {
  return async () => {
    for (const name of entityNames) {
      const mock = await getEntityMock(name);
      mock.set.mockImplementation(async (key, record) => {
        store[key] = JSON.parse(JSON.stringify(record));
      });
      mock.get.mockImplementation(async (key) =>
        store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
      );
    }
  };
}

async function seedWorkflowState(store, issueId, overrides = {}) {
  const wsKey = `ws:${issueId}:current`;
  store[wsKey] = {
    issueId,
    currentRequirementVersionId: null,
    currentSolutionVersionId: null,
    currentApprovalId: null,
    currentMockupVersionId: null,
    currentMockupApprovalId: null,
    updatedAt: Date.now(),
    ...overrides
  };
}

// ---------------------------------------------------------------------------
// 12.1 — Property 7: Completeness gate for development readiness
//
// checkReadiness returns { ready: false } when any of the five prerequisites
// is missing; returns { ready: true } only when ALL five are present AND
// approvals are valid for current versions.
//
// Validates: Requirements 9.1, 8.14, 7.5
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 7: Completeness gate for development readiness', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('ready=false when no workflow state exists', async () => {
    __resetAll();
    jest.resetModules();
    const store = {};
    await (await wireInMemoryStore(
      store,
      'workflow-state', 'approval', 'mockup-approval'
    ))();

    const { checkReadiness } = await import('../services/developmentReadyService.js');
    const result = await checkReadiness('nonexistent-issue');
    expect(result.ready).toBe(false);
    expect(result.missing.length).toBeGreaterThan(0);
  });

  test('ready=false when any single prerequisite is missing', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        versionIdArb,
        reviewerIdArb,
        // which field to omit: 0=req, 1=sol, 2=approval, 3=mockup, 4=mockupApproval
        fc.integer({ min: 0, max: 4 }),
        async (issueId, reqVerId, solVerId, mockupVerId, reviewerId, omitIndex) => {
          __resetAll();
          jest.resetModules();

          const store = {};
          await (await wireInMemoryStore(
            store,
            'workflow-state', 'approval', 'mockup-approval',
            'requirement-version', 'solution-version', 'mockup-version'
          ))();

          const reqId    = omitIndex === 0 ? null : reqVerId;
          const solId    = omitIndex === 1 ? null : solVerId;
          const apId     = omitIndex === 2 ? null : 'ap-valid';
          const mvId     = omitIndex === 3 ? null : mockupVerId;
          const maId     = omitIndex === 4 ? null : 'ma-valid';

          await seedWorkflowState(store, issueId, {
            currentRequirementVersionId: reqId,
            currentSolutionVersionId:    solId,
            currentApprovalId:           apId,
            currentMockupVersionId:      mvId,
            currentMockupApprovalId:     maId
          });

          // Seed a valid approval bound to the current req+sol versions
          if (apId) {
            store[`ap:${issueId}:${apId}`] = {
              approvalId: apId,
              requirementVersionId: reqId,
              solutionVersionId: solId
            };
          }

          // Seed a valid mockup approval bound to the current mockup version
          if (maId) {
            store[`ma:${issueId}:${maId}`] = {
              approvalId: maId,
              mockupVersionId: mvId
            };
          }

          const { checkReadiness } = await import('../services/developmentReadyService.js');
          const result = await checkReadiness(issueId);

          // Because one prerequisite is missing, should not be ready
          expect(result.ready).toBe(false);
          expect(result.missing.length).toBeGreaterThan(0);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('ready=true when ALL five prerequisites are present and approvals are valid', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        versionIdArb,
        async (issueId, reqVerId, solVerId, mockupVerId) => {
          __resetAll();
          jest.resetModules();

          const store = {};
          await (await wireInMemoryStore(
            store,
            'workflow-state', 'approval', 'mockup-approval',
            'requirement-version', 'solution-version', 'mockup-version'
          ))();

          const apId = 'ap-valid';
          const maId = 'ma-valid';

          await seedWorkflowState(store, issueId, {
            currentRequirementVersionId: reqVerId,
            currentSolutionVersionId:    solVerId,
            currentApprovalId:           apId,
            currentMockupVersionId:      mockupVerId,
            currentMockupApprovalId:     maId
          });

          // Approval must bind to current req+sol versions (isApprovalValid check)
          store[`ap:${issueId}:${apId}`] = {
            approvalId: apId,
            requirementVersionId: reqVerId,
            solutionVersionId: solVerId
          };

          // Mockup approval must bind to current mockup version (isMockupApprovalValid check)
          store[`ma:${issueId}:${maId}`] = {
            approvalId: maId,
            mockupVersionId: mockupVerId
          };

          const { checkReadiness } = await import('../services/developmentReadyService.js');
          const result = await checkReadiness(issueId);

          expect(result.ready).toBe(true);
          expect(result.missing).toHaveLength(0);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('ready=false when approval is present but not valid for current versions (drift)', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        fc.tuple(versionIdArb, versionIdArb).filter(([a, b]) => a !== b),
        versionIdArb,
        versionIdArb,
        async (issueId, [reqVerId, driftedReqVerId], solVerId, mockupVerId) => {
          __resetAll();
          jest.resetModules();

          const store = {};
          await (await wireInMemoryStore(
            store,
            'workflow-state', 'approval', 'mockup-approval'
          ))();

          const apId = 'ap-drifted';
          const maId = 'ma-valid';

          await seedWorkflowState(store, issueId, {
            currentRequirementVersionId: driftedReqVerId, // pointer has moved
            currentSolutionVersionId:    solVerId,
            currentApprovalId:           apId,
            currentMockupVersionId:      mockupVerId,
            currentMockupApprovalId:     maId
          });

          // Approval was recorded against the OLD req version — now drifted
          store[`ap:${issueId}:${apId}`] = {
            approvalId: apId,
            requirementVersionId: reqVerId,         // old version
            solutionVersionId: solVerId
          };

          // Valid mockup approval
          store[`ma:${issueId}:${maId}`] = {
            approvalId: maId,
            mockupVersionId: mockupVerId
          };

          const { checkReadiness } = await import('../services/developmentReadyService.js');
          const result = await checkReadiness(issueId);

          expect(result.ready).toBe(false);
          expect(result.missing.some((m) => /approval/i.test(m))).toBe(true);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('ready=false when mockup approval is present but not valid for current mockup version', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        fc.tuple(versionIdArb, versionIdArb).filter(([a, b]) => a !== b),
        async (issueId, reqVerId, solVerId, [mockupVerId, driftedMockupVerId]) => {
          __resetAll();
          jest.resetModules();

          const store = {};
          await (await wireInMemoryStore(
            store,
            'workflow-state', 'approval', 'mockup-approval'
          ))();

          const apId = 'ap-valid';
          const maId = 'ma-drifted';

          await seedWorkflowState(store, issueId, {
            currentRequirementVersionId: reqVerId,
            currentSolutionVersionId:    solVerId,
            currentApprovalId:           apId,
            currentMockupVersionId:      driftedMockupVerId, // pointer has moved
            currentMockupApprovalId:     maId
          });

          // Valid approval for current req+sol
          store[`ap:${issueId}:${apId}`] = {
            approvalId: apId,
            requirementVersionId: reqVerId,
            solutionVersionId: solVerId
          };

          // Mockup approval was recorded against the OLD mockup version
          store[`ma:${issueId}:${maId}`] = {
            approvalId: maId,
            mockupVersionId: mockupVerId // old version, doesn't match driftedMockupVerId
          };

          const { checkReadiness } = await import('../services/developmentReadyService.js');
          const result = await checkReadiness(issueId);

          expect(result.ready).toBe(false);
          expect(result.missing.some((m) => /mockup approval/i.test(m))).toBe(true);
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 12.2 — Property 12: Transition safety and name-based matching
//
// transitionToStatus returns ok only when an available transition has
// to.name === targetStatusName. The match is by exact to.name (case-sensitive),
// not by id or index. When no match exists, returns { error } without calling
// the transition POST endpoint.
//
// Validates: Requirements 10.2, 10.3, 10.5
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 12: Transition safety and name-based matching', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('returns ok when a transition with matching to.name exists', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueKeyArb,
        transitionsArb,
        async (issueKey, transitions) => {
          __resetAll();
          jest.resetModules();

          if (transitions.length === 0) return; // skip empty

          const { requestJira, asUser } = await import('../__mocks__/@forge/api.js');
          const targetTransition = transitions[0]; // always pick the first
          const targetName = targetTransition.to.name;

          // Track whether POST was called and with what id
          let postCalled = false;
          let postedId = null;

          const mockRequestJira = jest.fn().mockImplementation(async (_routeArg, opts) => {
            if (opts && opts.method === 'POST') {
              postCalled = true;
              const body = JSON.parse(opts.body);
              postedId = body.transition.id;
              return { ok: true, json: async () => ({}) };
            }
            // GET transitions
            return { ok: true, json: async () => ({ transitions }) };
          });

          asUser.mockReturnValue({ requestJira: mockRequestJira });

          const { transitionToStatus } = await import('../services/jiraTransitionService.js');
          const result = await transitionToStatus(issueKey, targetName);

          expect(result.error).toBeUndefined();
          expect(result.ok).toBe(true);
          expect(result.transitionId).toBe(targetTransition.id);
          expect(postCalled).toBe(true);
          expect(postedId).toBe(targetTransition.id);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('returns error when no transition has matching to.name', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueKeyArb,
        transitionsArb,
        statusNameArb,
        async (issueKey, transitions, targetName) => {
          __resetAll();
          jest.resetModules();

          // Filter out any transition that happens to match targetName
          const filteredTransitions = transitions.filter(
            (t) => t.to.name !== targetName
          );

          const { requestJira, asUser } = await import('../__mocks__/@forge/api.js');

          let postCalled = false;
          asUser.mockReturnValue({
            requestJira: jest.fn().mockImplementation(async (_routeArg, opts) => {
              if (opts && opts.method === 'POST') {
                postCalled = true;
                return { ok: true, json: async () => ({}) };
              }
              return { ok: true, json: async () => ({ transitions: filteredTransitions }) };
            })
          });

          const { transitionToStatus } = await import('../services/jiraTransitionService.js');
          const result = await transitionToStatus(issueKey, targetName);

          // Should return an error, not ok
          expect(result.error).toBeDefined();
          expect(result.ok).toBeUndefined();

          // POST must NOT have been called (Req 10.3)
          expect(postCalled).toBe(false);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('matching is case-sensitive: does not match if case differs', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueKeyArb,
        // A name with at least one lowercase letter so we can uppercase it
        fc.string({ minLength: 2, maxLength: 15 })
          .map((s) => s.replace(/[^a-z]/g, 'a'))
          .filter((s) => s.length >= 2),
        async (issueKey, lowerName) => {
          __resetAll();
          jest.resetModules();

          const upperName = lowerName.toUpperCase();
          // Confirm they differ (some strings might already be all uppercase after mapping)
          if (lowerName === upperName) return;

          const transition = {
            id: 'tid-1',
            name: 'Go ' + lowerName,
            to: { name: lowerName, statusCategory: {} }
          };

          const { asUser } = await import('../__mocks__/@forge/api.js');
          asUser.mockReturnValue({
            requestJira: jest.fn().mockImplementation(async (_routeArg, opts) => {
              if (opts && opts.method === 'POST') {
                return { ok: true, json: async () => ({}) };
              }
              return { ok: true, json: async () => ({ transitions: [transition] }) };
            })
          });

          const { transitionToStatus } = await import('../services/jiraTransitionService.js');

          // Searching for the uppercase version should NOT match the lowercase to.name
          const result = await transitionToStatus(issueKey, upperName);
          expect(result.error).toBeDefined();
        }
      ),
      { numRuns: 50 }
    );
  });

  test('never uses a fixed transition ID — matches by to.name each time', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueKeyArb,
        fc.uniqueArray(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 8 }).map((s) => s.replace(/[^a-z0-9]/g, 'a') || 'tid'),
            name: statusNameArb,
            to: fc.record({ name: statusNameArb, statusCategory: fc.constant({}) })
          }),
          { selector: (t) => t.to.name, minLength: 2, maxLength: 6 }
        ),
        fc.integer({ min: 0, max: 5 }),
        async (issueKey, transitions, pickIndex) => {
          __resetAll();
          jest.resetModules();

          if (transitions.length === 0) return;

          const idx = pickIndex % transitions.length;
          const target = transitions[idx];
          const targetName = target.to.name;

          // Shuffle to vary order
          const shuffled = [...transitions].reverse();

          const { asUser } = await import('../__mocks__/@forge/api.js');
          const postCalls = [];
          asUser.mockReturnValue({
            requestJira: jest.fn().mockImplementation(async (_routeArg, opts) => {
              if (opts && opts.method === 'POST') {
                const body = JSON.parse(opts.body);
                postCalls.push(body.transition.id);
                return { ok: true, json: async () => ({}) };
              }
              return { ok: true, json: async () => ({ transitions: shuffled }) };
            })
          });

          const { transitionToStatus } = await import('../services/jiraTransitionService.js');
          const result = await transitionToStatus(issueKey, targetName);

          if (!result.error) {
            // The ID used in the POST must be the one whose to.name matched
            expect(postCalls[0]).toBe(target.id);
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 12.3 — Property 13: State and record preservation on transition failure
//
// When transitionToStatus returns an error, the workflow-state is unchanged
// and no new records are written.
//
// Validates: Requirements 10.4, 10 invariant
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 13: State and record preservation on transition failure', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('workflow-state unchanged after a failed transition attempt', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueKeyArb,
        issueIdArb,
        versionIdArb,
        versionIdArb,
        statusNameArb,
        async (issueKey, issueId, reqVerId, solVerId, unavailableTarget) => {
          __resetAll();
          jest.resetModules();

          const store = {};
          await (await wireInMemoryStore(
            store,
            'workflow-state', 'approval', 'mockup-approval',
            'requirement-version', 'solution-version', 'mockup-version', 'activity-history'
          ))();

          // Seed workflow state
          const initialState = {
            issueId,
            currentRequirementVersionId: reqVerId,
            currentSolutionVersionId: solVerId,
            currentApprovalId: null,
            currentMockupVersionId: null,
            currentMockupApprovalId: null,
            updatedAt: 1000
          };
          store[`ws:${issueId}:current`] = JSON.parse(JSON.stringify(initialState));

          // No transition matches unavailableTarget
          const availableTransitions = [
            { id: 'tid-other', name: 'Go somewhere', to: { name: 'OTHER STATUS', statusCategory: {} } }
          ].filter((t) => t.to.name !== unavailableTarget);

          const { asUser } = await import('../__mocks__/@forge/api.js');
          asUser.mockReturnValue({
            requestJira: jest.fn().mockImplementation(async (_routeArg, opts) => {
              if (opts && opts.method === 'POST') {
                return { ok: true, json: async () => ({}) };
              }
              return { ok: true, json: async () => ({ transitions: availableTransitions }) };
            })
          });

          const { transitionToStatus } = await import('../services/jiraTransitionService.js');
          const result = await transitionToStatus(issueKey, unavailableTarget);

          // transitionToStatus should have returned an error
          expect(result.error).toBeDefined();

          // Workflow state must be unchanged
          const stateAfter = store[`ws:${issueId}:current`];
          expect(stateAfter).toEqual(initialState);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('no new requirement/solution/mockup/approval records written after failed transition', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueKeyArb,
        issueIdArb,
        versionIdArb,
        statusNameArb,
        async (issueKey, issueId, reqVerId, unavailableTarget) => {
          __resetAll();
          jest.resetModules();

          const writtenKeys = [];
          const store = {};

          // Track all sets on immutable entities
          for (const entityName of [
            'workflow-state', 'requirement-version', 'solution-version',
            'mockup-version', 'approval', 'mockup-approval', 'activity-history'
          ]) {
            const mock = await getEntityMock(entityName);
            mock.set.mockImplementation(async (key, record) => {
              store[key] = JSON.parse(JSON.stringify(record));
              writtenKeys.push({ entityName, key });
            });
            mock.get.mockImplementation(async (key) =>
              store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
            );
          }

          // Seed workflow state
          store[`ws:${issueId}:current`] = {
            issueId,
            currentRequirementVersionId: reqVerId,
            currentSolutionVersionId: null,
            updatedAt: 1000
          };

          const recordCountBefore = Object.keys(store).length;
          writtenKeys.length = 0; // reset tracking

          // No matching transition
          const { asUser } = await import('../__mocks__/@forge/api.js');
          asUser.mockReturnValue({
            requestJira: jest.fn().mockResolvedValue({
              ok: true,
              json: async () => ({ transitions: [] })
            })
          });

          const { transitionToStatus } = await import('../services/jiraTransitionService.js');
          const result = await transitionToStatus(issueKey, unavailableTarget);

          expect(result.error).toBeDefined();

          // No new records must have been written by transitionToStatus
          const newWrites = writtenKeys.filter((w) =>
            w.entityName !== 'workflow-state' ||
            w.key !== `ws:${issueId}:current`
          );
          expect(newWrites).toHaveLength(0);

          // Total record count in store must not have grown
          const recordCountAfter = Object.keys(store).length;
          expect(recordCountAfter).toBe(recordCountBefore);
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 12.4 — Property 8: AI schema gate with deterministic validation (handoff)
//
// For any string not matching the handoff schema, validateHandoff returns
// { valid: false }. For any valid handoff JSON, validateHandoff returns
// { valid: true, data: ... } and re-validation of the same text returns
// the same result (deterministic).
//
// Validates: Requirements 9.3, 11.1
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 8: AI schema gate (handoff)', () => {
  /**
   * Arbitrary for a valid handoff object.
   */
  const validHandoffArb = fc.record({
    acceptanceCriteria: fc.array(fc.string({ minLength: 1, maxLength: 80 }), { minLength: 0, maxLength: 5 }),
    implementationNotes: fc.string({ minLength: 0, maxLength: 200 }),
    openQuestions: fc.array(fc.string({ minLength: 1, maxLength: 80 }), { minLength: 0, maxLength: 5 }),
    risks: fc.array(fc.string({ minLength: 1, maxLength: 80 }), { minLength: 0, maxLength: 5 })
  });

  test('accepts valid handoff JSON and result is deterministic', async () => {
    const { validateHandoff } = await import('../services/aiValidator.js');

    fc.assert(
      fc.property(validHandoffArb, (handoffObj) => {
        const text = JSON.stringify(handoffObj);

        const result1 = validateHandoff(text);
        const result2 = validateHandoff(text);

        expect(result1.valid).toBe(true);
        expect(result1.data).toEqual(handoffObj);

        // Determinism: same text → same result
        expect(result2.valid).toBe(result1.valid);
        expect(result2.data).toEqual(result1.data);
      }),
      { numRuns: 100 }
    );
  });

  test('rejects invalid JSON', async () => {
    const { validateHandoff } = await import('../services/aiValidator.js');
    const result = validateHandoff('not valid json {{');
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  test('rejects JSON missing required fields', async () => {
    const { validateHandoff } = await import('../services/aiValidator.js');

    fc.assert(
      fc.property(
        // Objects that are missing at least one required field
        fc.oneof(
          fc.constant({}),
          fc.constant({ acceptanceCriteria: [] }),
          fc.constant({ implementationNotes: 'notes' }),
          fc.constant({ acceptanceCriteria: [], implementationNotes: 'notes' }),
          fc.constant({ acceptanceCriteria: [], implementationNotes: 'notes', openQuestions: [] })
          // missing risks
        ),
        (obj) => {
          const result = validateHandoff(JSON.stringify(obj));
          expect(result.valid).toBe(false);
          expect(result.errors.length).toBeGreaterThan(0);
        }
      ),
      { numRuns: 50 }
    );
  });

  test('rejects objects with wrong field types', async () => {
    const { validateHandoff } = await import('../services/aiValidator.js');

    const invalidCases = [
      { acceptanceCriteria: 'not-array', implementationNotes: 'notes', openQuestions: [], risks: [] },
      { acceptanceCriteria: [], implementationNotes: 42, openQuestions: [], risks: [] },
      { acceptanceCriteria: [], implementationNotes: 'notes', openQuestions: 'not-array', risks: [] },
      { acceptanceCriteria: [], implementationNotes: 'notes', openQuestions: [], risks: 'not-array' }
    ];

    for (const obj of invalidCases) {
      const result = validateHandoff(JSON.stringify(obj));
      expect(result.valid).toBe(false);
    }
  });

  test('rejects objects with additionalProperties', async () => {
    const { validateHandoff } = await import('../services/aiValidator.js');

    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }).map((s) => s.replace(/[^a-z]/g, 'a') || 'extraField'),
        (extraKey) => {
          const obj = {
            acceptanceCriteria: [],
            implementationNotes: 'notes',
            openQuestions: [],
            risks: [],
            [extraKey]: 'extra'
          };
          const result = validateHandoff(JSON.stringify(obj));
          // additionalProperties: false — extra key makes it invalid
          expect(result.valid).toBe(false);
        }
      ),
      { numRuns: 50 }
    );
  });

  test('validateWithSchema dispatcher routes "handoff" correctly', async () => {
    const { validateWithSchema } = await import('../services/aiValidator.js');

    const validHandoff = {
      acceptanceCriteria: ['crit1'],
      implementationNotes: 'notes',
      openQuestions: [],
      risks: []
    };
    const result = validateWithSchema(JSON.stringify(validHandoff), 'handoff');
    expect(result.valid).toBe(true);
    expect(result.data).toEqual(validHandoff);
  });
});

// ---------------------------------------------------------------------------
// 12.5 — Property 9: AI rejection produces no stored records (handoff)
//
// When the LLM returns invalid handoff JSON for generateHandoff:
//   - The result contains { error }
//   - No activity-history record is written
//   - No workflow-state changes are made
//
// Validates: Requirements 9.4, 11.2
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 9: AI rejection produces no stored records (handoff)', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('no records stored and no state change when LLM returns invalid handoff JSON', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        versionIdArb,
        // Invalid JSON strings that do NOT conform to the handoff schema
        fc.oneof(
          fc.constant('not json at all'),
          fc.constant('{}'),
          fc.constant('{"acceptanceCriteria": []}'),
          fc.constant('{"implementationNotes": "notes only, no other fields"}'),
          fc.constant('{"acceptanceCriteria": [], "implementationNotes": "n", "openQuestions": [], "risks": [], "extra": true}')
        ),
        async (issueId, reqVerId, solVerId, mockupVerId, invalidLlmOutput) => {
          __resetAll();
          jest.resetModules();

          const store = {};
          const writtenRecords = {};

          // Wire all entity mocks, tracking writes
          for (const entityName of [
            'workflow-state', 'requirement-version', 'solution-version',
            'mockup-version', 'approval', 'mockup-approval', 'activity-history'
          ]) {
            const mock = await getEntityMock(entityName);
            mock.set.mockImplementation(async (key, record) => {
              store[key] = JSON.parse(JSON.stringify(record));
              if (!writtenRecords[entityName]) writtenRecords[entityName] = [];
              writtenRecords[entityName].push(key);
            });
            mock.get.mockImplementation(async (key) =>
              store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
            );
          }

          // Seed a fully ready workflow state so checkReadiness passes
          const apId = 'ap-valid';
          const maId = 'ma-valid';

          await seedWorkflowState(store, issueId, {
            currentRequirementVersionId: reqVerId,
            currentSolutionVersionId:    solVerId,
            currentApprovalId:           apId,
            currentMockupVersionId:      mockupVerId,
            currentMockupApprovalId:     maId
          });

          store[`ap:${issueId}:${apId}`] = {
            approvalId: apId,
            requirementVersionId: reqVerId,
            solutionVersionId: solVerId
          };

          store[`ma:${issueId}:${maId}`] = {
            approvalId: maId,
            mockupVersionId: mockupVerId
          };

          // Seed requirement and solution versions for the prompt builder
          store[`rv:${issueId}:${reqVerId}`] = {
            versionId: reqVerId,
            content: { summary: 'Test', goals: [], acceptanceCriteria: [] }
          };
          store[`sv:${issueId}:${solVerId}`] = {
            versionId: solVerId,
            description: 'Test solution',
            approach: 'Standard'
          };

          const stateBeforeGenerate = JSON.parse(JSON.stringify(store[`ws:${issueId}:current`]));

          // Reset writes tracking after seeding
          Object.keys(writtenRecords).forEach((k) => delete writtenRecords[k]);

          // Mock the LLM to return invalid output
          const { chat } = await import('../__mocks__/@forge/llm.js');
          chat.mockResolvedValue({
            choices: [{ message: { content: invalidLlmOutput } }]
          });

          const { generateHandoff } = await import('../services/developmentReadyService.js');
          const result = await generateHandoff(issueId, 'tester');

          // Should return error
          expect(result.error).toBeDefined();
          expect(result.handoff).toBeUndefined();

          // No activity-history records written (Req 11.2, 9.4)
          expect(writtenRecords['activity-history'] || []).toHaveLength(0);

          // Workflow-state must be unchanged
          const stateAfterGenerate = store[`ws:${issueId}:current`];
          expect(stateAfterGenerate).toEqual(stateBeforeGenerate);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('no records stored when checkReadiness fails (incomplete workflow state)', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        async (issueId) => {
          __resetAll();
          jest.resetModules();

          const store = {};
          const writtenRecords = {};

          for (const entityName of [
            'workflow-state', 'requirement-version', 'solution-version',
            'mockup-version', 'approval', 'mockup-approval', 'activity-history'
          ]) {
            const mock = await getEntityMock(entityName);
            mock.set.mockImplementation(async (key, record) => {
              store[key] = JSON.parse(JSON.stringify(record));
              if (!writtenRecords[entityName]) writtenRecords[entityName] = [];
              writtenRecords[entityName].push(key);
            });
            mock.get.mockImplementation(async (key) =>
              store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
            );
          }

          // Seed an INCOMPLETE workflow state (no solution, no mockup, etc.)
          await seedWorkflowState(store, issueId, {
            currentRequirementVersionId: 'rv-1',
            currentSolutionVersionId:    null, // missing
            currentApprovalId:           null,
            currentMockupVersionId:      null,
            currentMockupApprovalId:     null
          });

          // Reset writes tracking
          Object.keys(writtenRecords).forEach((k) => delete writtenRecords[k]);

          const { generateHandoff } = await import('../services/developmentReadyService.js');
          const result = await generateHandoff(issueId, 'tester');

          expect(result.error).toBeDefined();

          // No records must have been written
          const totalWrites = Object.values(writtenRecords).reduce((sum, arr) => sum + arr.length, 0);
          expect(totalWrites).toBe(0);
        }
      ),
      { numRuns: 100 }
    );
  });
});
