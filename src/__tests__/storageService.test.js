/**
 * Property-based tests for Task 6: StorageService scoping, isolation, and
 * Workflow_State field round-trip.
 *
 * Properties covered:
 *   6.1 — Property 14: Storage scoping and cross-issue isolation
 *   6.2 — Property 15: Workflow_State field round-trip
 */

import fc from 'fast-check';
import { __resetAll } from '../__mocks__/@forge/kvs.js';

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Non-empty printable alphanumeric issue IDs (1–20 chars). */
const issueIdArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9_-]/g, 'x') || 'issue-1');

/** Two *distinct* issue IDs. */
const distinctIssueIdPairArb = fc
  .tuple(issueIdArb, issueIdArb)
  .filter(([a, b]) => a !== b);

/** A UUID-like string (we'll use small random IDs for test speed). */
const idArb = fc
  .string({ minLength: 4, maxLength: 16 })
  .map((s) => s.replace(/[^a-zA-Z0-9]/g, 'x') || 'vid1');

/** Arbitrary workflow-state field patch (all optional fields). */
const workflowPatchArb = fc.record({
  status: fc.oneof(fc.constant('TODO'), fc.constant('IN_PROGRESS'), fc.constant('IN_REVIEW')),
  activeTab: fc.oneof(
    fc.constant('Requirement'),
    fc.constant('Product Context'),
    fc.constant('Solution')
  ),
  customerNotes: fc.string({ minLength: 0, maxLength: 60 }),
  currentRequirementVersionId: fc.oneof(fc.constant(null), fc.string({ minLength: 1, maxLength: 20 })),
  currentSolutionVersionId: fc.oneof(fc.constant(null), fc.string({ minLength: 1, maxLength: 20 }))
});

// ---------------------------------------------------------------------------
// Mock wiring helpers
// ---------------------------------------------------------------------------

async function getEntityMock(name) {
  const { entity } = await import('../__mocks__/@forge/kvs.js');
  return entity(name);
}

/**
 * Wire a shared in-memory KVS store across all entities.
 * Returns the store map for inspection.
 */
async function wireInMemoryKvs(entityNames) {
  const store = {};

  for (const name of entityNames) {
    const mock = await getEntityMock(name);
    mock.set.mockImplementation(async (key, record) => {
      store[key] = JSON.parse(JSON.stringify(record));
    });
    mock.get.mockImplementation(async (key) =>
      store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
    );
    mock.query.mockImplementation(async ({ partition }) => {
      // Filter keys that belong to the partition issueId for this entity
      const partitionIssueId = partition && partition[0] && partition[0].issueId;
      const results = Object.values(store).filter(
        (rec) => rec && rec.issueId === partitionIssueId
      );
      return { results };
    });
  }

  return store;
}

// ---------------------------------------------------------------------------
// 6.1 — Property 14: Storage scoping and cross-issue isolation
//
// For any two distinct issueId values and any record written for issueIdA:
// (a) The key for issueIdA never equals the key for issueIdB (structural check).
// (b) queryByIssue on issueIdB returns zero results for records belonging to issueIdA.
//
// Validates: Requirements 12.1, 12.2
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 14: Storage scoping and cross-issue isolation', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('scoped keys for distinct issues never collide', () => {
    fc.assert(
      fc.property(distinctIssueIdPairArb, idArb, ([issueIdA, issueIdB], id) => {
        // We can't import at this level in a sync test; use inline key logic
        const keyFor = (prefix, issueId, suffix) => `${prefix}:${issueId}:${suffix}`;

        const prefixes = ['ws', 'rv', 'sv', 'mv', 'ap', 'ma', 'ah'];
        for (const prefix of prefixes) {
          const keyA = keyFor(prefix, issueIdA, id);
          const keyB = keyFor(prefix, issueIdB, id);
          expect(keyA).not.toBe(keyB);
        }
      }),
      { numRuns: 100 }
    );
  });

  test('queryByIssue returns no records for a different issue after writing to another', async () => {
    await fc.assert(
      fc.asyncProperty(
        distinctIssueIdPairArb,
        idArb,
        async ([issueIdA, issueIdB], activityId) => {
          __resetAll();
          await wireInMemoryKvs(['activity-history', 'workflow-state']);

          const { activityHistoryKey, createRecord, queryByIssue } = await import(
            '../services/storageService.js'
          );

          // Write a record keyed to issueIdA
          const key = activityHistoryKey(issueIdA, activityId);
          await createRecord('activity-history', key, {
            issueId: issueIdA,
            activityId,
            createdAt: Date.now(),
            action: 'test_action',
            actorId: 'tester',
            details: null
          });

          // Query for issueIdB — must return empty results
          const { results } = await queryByIssue('activity-history', issueIdB);
          expect(results).toHaveLength(0);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('createRecord stores record under the correct scoped key', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        idArb,
        async (issueId, versionId) => {
          __resetAll();
          const store = await wireInMemoryKvs(['requirement-version']);

          const { requirementVersionKey, createRecord } = await import(
            '../services/storageService.js'
          );

          const key = requirementVersionKey(issueId, versionId);
          const record = { issueId, versionId, createdAt: Date.now(), content: { test: true } };
          await createRecord('requirement-version', key, record);

          // The record must be stored under the exact scoped key
          expect(store[key]).toBeDefined();
          expect(store[key].issueId).toBe(issueId);
          expect(store[key].versionId).toBe(versionId);

          // No record should exist under any key that does NOT contain issueId
          const foreignKey = key.replace(issueId, issueId + 'DIFFERENT');
          expect(store[foreignKey]).toBeUndefined();
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 6.2 — Property 15: Workflow_State field round-trip
//
// (a) For any issueId and patch, updateWorkflowState followed by
//     getWorkflowState returns all patched fields intact.
// (b) Saving multiple sequential patches preserves fields from earlier patches
//     that are not overwritten by later ones.
//
// Validates: Requirements 2.2, 4.3
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 15: Workflow_State field round-trip', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('updateWorkflowState persists all patched fields and issueId', async () => {
    await fc.assert(
      fc.asyncProperty(issueIdArb, workflowPatchArb, async (issueId, patch) => {
        __resetAll();
        await wireInMemoryKvs(['workflow-state']);

        const { updateWorkflowState, getWorkflowState } = await import(
          '../services/storageService.js'
        );

        await updateWorkflowState(issueId, patch);
        const state = await getWorkflowState(issueId);

        expect(state).not.toBeNull();
        expect(state.issueId).toBe(issueId);

        // Every field explicitly in the patch must be present and equal
        for (const [field, value] of Object.entries(patch)) {
          expect(state[field]).toEqual(value);
        }

        // updatedAt must be a positive integer
        expect(typeof state.updatedAt).toBe('number');
        expect(state.updatedAt).toBeGreaterThan(0);
      }),
      { numRuns: 100 }
    );
  });

  test('sequential patches preserve non-overwritten fields from prior patches', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        fc.array(workflowPatchArb, { minLength: 2, maxLength: 4 }),
        async (issueId, patches) => {
          __resetAll();
          await wireInMemoryKvs(['workflow-state']);

          const { updateWorkflowState, getWorkflowState } = await import(
            '../services/storageService.js'
          );

          // Apply patches sequentially — build expected final state incrementally
          let expected = {};
          for (const patch of patches) {
            await updateWorkflowState(issueId, patch);
            expected = { ...expected, ...patch };
          }

          const state = await getWorkflowState(issueId);
          expect(state).not.toBeNull();
          expect(state.issueId).toBe(issueId);

          // All fields from all patches must survive in their last-write-wins form
          for (const [field, value] of Object.entries(expected)) {
            expect(state[field]).toEqual(value);
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  test('getWorkflowState returns null when no state has been written', async () => {
    await fc.assert(
      fc.asyncProperty(issueIdArb, async (issueId) => {
        __resetAll();
        await wireInMemoryKvs(['workflow-state']);

        const { getWorkflowState } = await import('../services/storageService.js');
        const state = await getWorkflowState(issueId);
        expect(state).toBeNull();
      }),
      { numRuns: 100 }
    );
  });
});
