/**
 * Property-based tests for Task 10: Validation tab — approval bound to exact
 * versions and drift invalidation.
 *
 * Properties covered:
 *   10.1 — Property 5: Approval binding and round-trip
 *   10.2 — Property 6: Approval version-drift invalidation
 */

import fc from 'fast-check';
import { __resetAll } from '../__mocks__/@forge/kvs.js';

// ---------------------------------------------------------------------------
// fast-check arbitraries
// ---------------------------------------------------------------------------

/** Non-empty printable alphanumeric issue IDs. */
const issueIdArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9_-]/g, 'x') || 'issue-1');

/** Non-empty version-ID strings (UUID-like). */
const versionIdArb = fc
  .string({ minLength: 1, maxLength: 36 })
  .map((s) => s.replace(/[^a-zA-Z0-9-]/g, 'x') || 'v-1');

/** Reviewer IDs. */
const reviewerIdArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9_-]/g, 'x') || 'reviewer-1');

/** Optional reviewer name strings. */
const reviewerNameArb = fc.oneof(
  fc.constant(null),
  fc.string({ minLength: 1, maxLength: 40 })
);

/** Decision values. */
const decisionArb = fc.oneof(
  fc.constant('approved'),
  fc.constant('change_requested')
);

/** Optional feedback strings. */
const feedbackArb = fc.oneof(
  fc.constant(''),
  fc.string({ minLength: 1, maxLength: 100 })
);

// ---------------------------------------------------------------------------
// In-memory KVS wiring helpers
// ---------------------------------------------------------------------------

async function getEntityMock(name) {
  const { entity } = await import('../__mocks__/@forge/kvs.js');
  return entity(name);
}

/**
 * Wire a shared in-memory store across the approval and workflow-state entities.
 * Returns the store map for inspection.
 */
async function wireInMemoryKvs() {
  const store = {};

  const apMock = await getEntityMock('approval');
  const wsMock = await getEntityMock('workflow-state');

  for (const mock of [apMock, wsMock]) {
    mock.set.mockImplementation(async (key, record) => {
      store[key] = JSON.parse(JSON.stringify(record));
    });
    mock.get.mockImplementation(async (key) =>
      store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
    );
  }

  return store;
}

/**
 * Seed the workflow-state for `issueId` with the given version pointers.
 */
async function seedWorkflowState(store, issueId, reqVersionId, solVersionId, currentApprovalId = null) {
  const wsKey = `ws:${issueId}:current`;
  store[wsKey] = {
    issueId,
    currentRequirementVersionId: reqVersionId,
    currentSolutionVersionId: solVersionId,
    currentApprovalId,
    updatedAt: Date.now()
  };
}

// ---------------------------------------------------------------------------
// 10.1 — Property 5: Approval binding and round-trip
//
// For any (issueId, reqVersionId, solVersionId, reviewerId, decision, feedback):
//   1. recordApproval succeeds and returns an approvalId
//   2. getApproval(issueId, approvalId) returns a record equal to what was written
//   3. The returned record's requirementVersionId === the current pointer
//   4. The returned record's solutionVersionId   === the current pointer
//
// Validates: Requirements 7.2, 7.3
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 5: Approval binding and round-trip', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('recorded approval is retrievable and equal to what was written', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        reviewerIdArb,
        reviewerNameArb,
        decisionArb,
        feedbackArb,
        async (issueId, reqVerId, solVerId, reviewerId, reviewerName, decision, feedback) => {
          __resetAll();
          const store = await wireInMemoryKvs();

          // Seed a workflow-state so recordApproval can read the current pointers
          await seedWorkflowState(store, issueId, reqVerId, solVerId);

          const { recordApproval, getApproval } = await import('../services/validationService.js');

          const result = await recordApproval(issueId, {
            reviewerId,
            reviewerName,
            decision,
            feedback
          });

          // Should succeed
          expect(result.error).toBeUndefined();
          expect(typeof result.approvalId).toBe('string');
          expect(result.approvalId.length).toBeGreaterThan(0);

          // Round-trip: re-reading by approvalId must return equal data
          const retrieved = await getApproval(issueId, result.approvalId);
          expect(retrieved).not.toBeNull();
          expect(retrieved.approvalId).toBe(result.approvalId);
          expect(retrieved.issueId).toBe(issueId);

          // Binding: stored version IDs must equal the current pointers at the time of recording
          expect(retrieved.requirementVersionId).toBe(reqVerId);
          expect(retrieved.solutionVersionId).toBe(solVerId);

          // Payload fields
          expect(retrieved.reviewerId).toBe(reviewerId);
          expect(retrieved.decision).toBe(decision);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('workflow-state currentApprovalId is updated after recording', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        reviewerIdArb,
        decisionArb,
        async (issueId, reqVerId, solVerId, reviewerId, decision) => {
          __resetAll();
          const store = await wireInMemoryKvs();
          await seedWorkflowState(store, issueId, reqVerId, solVerId);

          const { recordApproval } = await import('../services/validationService.js');
          const { getWorkflowState } = await import('../services/storageService.js');

          const result = await recordApproval(issueId, { reviewerId, decision, feedback: '' });
          expect(result.error).toBeUndefined();

          const state = await getWorkflowState(issueId);
          expect(state.currentApprovalId).toBe(result.approvalId);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('approval records are immutable — subsequent reads return unchanged data', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        reviewerIdArb,
        decisionArb,
        async (issueId, reqVerId, solVerId, reviewerId, decision) => {
          __resetAll();
          const store = await wireInMemoryKvs();
          await seedWorkflowState(store, issueId, reqVerId, solVerId);

          const { recordApproval, getApproval } = await import('../services/validationService.js');

          const result = await recordApproval(issueId, { reviewerId, decision, feedback: 'first' });
          expect(result.error).toBeUndefined();

          const first = await getApproval(issueId, result.approvalId);

          // Read again — must be identical
          const second = await getApproval(issueId, result.approvalId);
          expect(second).toEqual(first);
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 10.2 — Property 6: Approval version-drift invalidation
//
// For any initial (reqVerId, solVerId) and an approval recorded against them:
//   (a) isApprovalValid(approval, state) is true while the pointers are unchanged
//   (b) After moving either pointer to a new version, isApprovalValid returns false
//       for the prior approval — without mutating the approval record
//   (c) A fresh approval recorded after the pointer move is valid
//   (d) Development readiness requires at least one approval valid for the current versions
//
// Validates: Requirements 7.4, 7.5
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 6: Approval version-drift invalidation', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('approval valid while pointers unchanged, invalid after pointer moves', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        versionIdArb,
        // A second requirement version ID distinct from the first
        fc.tuple(versionIdArb, versionIdArb).filter(([a, b]) => a !== b),
        reviewerIdArb,
        decisionArb,
        async (issueId, reqVerId, solVerId, [newReqVerId, newSolVerId], reviewerId, decision) => {
          __resetAll();
          const store = await wireInMemoryKvs();
          await seedWorkflowState(store, issueId, reqVerId, solVerId);

          const { recordApproval, getApproval, isApprovalValid } = await import(
            '../services/validationService.js'
          );
          const { getWorkflowState, updateWorkflowState } = await import(
            '../services/storageService.js'
          );

          // Record an approval against the original versions
          const result = await recordApproval(issueId, { reviewerId, decision, feedback: '' });
          expect(result.error).toBeUndefined();

          const approval = await getApproval(issueId, result.approvalId);
          const stateBeforeDrift = await getWorkflowState(issueId);

          // (a) Valid while pointers match
          expect(isApprovalValid(approval, stateBeforeDrift)).toBe(true);

          // Simulate drift: save a new requirement version and move the pointer
          await updateWorkflowState(issueId, { currentRequirementVersionId: newReqVerId });
          const stateAfterDrift = await getWorkflowState(issueId);

          // (b) The approval is now invalid — pointer no longer matches
          expect(isApprovalValid(approval, stateAfterDrift)).toBe(false);

          // The approval record itself must be unmodified
          const approvalAfterDrift = await getApproval(issueId, result.approvalId);
          expect(approvalAfterDrift).toEqual(approval);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('approval invalid after solution version pointer moves', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        versionIdArb,
        fc.tuple(versionIdArb, versionIdArb).filter(([a, b]) => a !== b),
        reviewerIdArb,
        async (issueId, reqVerId, [solVerId, newSolVerId], reviewerId) => {
          __resetAll();
          const store = await wireInMemoryKvs();
          await seedWorkflowState(store, issueId, reqVerId, solVerId);

          const { recordApproval, getApproval, isApprovalValid } = await import(
            '../services/validationService.js'
          );
          const { getWorkflowState, updateWorkflowState } = await import(
            '../services/storageService.js'
          );

          const result = await recordApproval(issueId, {
            reviewerId,
            decision: 'approved',
            feedback: ''
          });
          expect(result.error).toBeUndefined();

          const approval = await getApproval(issueId, result.approvalId);

          // Before drift — valid
          const stateBefore = await getWorkflowState(issueId);
          expect(isApprovalValid(approval, stateBefore)).toBe(true);

          // Move solution version pointer
          await updateWorkflowState(issueId, { currentSolutionVersionId: newSolVerId });
          const stateAfter = await getWorkflowState(issueId);

          // After drift — invalid
          expect(isApprovalValid(approval, stateAfter)).toBe(false);

          // Approval record unmodified
          const approvalAfter = await getApproval(issueId, result.approvalId);
          expect(approvalAfter).toEqual(approval);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('new approval recorded after pointer move is valid for the new versions', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        fc.tuple(versionIdArb, versionIdArb).filter(([a, b]) => a !== b),
        versionIdArb,
        reviewerIdArb,
        async (issueId, [reqVerId, newReqVerId], solVerId, reviewerId) => {
          __resetAll();
          const store = await wireInMemoryKvs();
          await seedWorkflowState(store, issueId, reqVerId, solVerId);

          const { recordApproval, getApproval, isApprovalValid } = await import(
            '../services/validationService.js'
          );
          const { updateWorkflowState, getWorkflowState } = await import(
            '../services/storageService.js'
          );

          // Record an old approval
          const oldResult = await recordApproval(issueId, {
            reviewerId,
            decision: 'approved',
            feedback: 'old version'
          });
          expect(oldResult.error).toBeUndefined();

          // Move the pointer to a new requirement version
          const driftedReqVerId = newReqVerId === reqVerId ? `${newReqVerId}-drifted` : newReqVerId;
          await updateWorkflowState(issueId, { currentRequirementVersionId: driftedReqVerId });

          // Record a new approval against the updated pointers
          const newResult = await recordApproval(issueId, {
            reviewerId,
            decision: 'approved',
            feedback: 'new version'
          });
          expect(newResult.error).toBeUndefined();

          const newApproval = await getApproval(issueId, newResult.approvalId);
          const currentState = await getWorkflowState(issueId);

          // (c) New approval is valid for current state
          expect(isApprovalValid(newApproval, currentState)).toBe(true);

          // Old approval is invalid for current state
          const oldApproval = await getApproval(issueId, oldResult.approvalId);
          expect(isApprovalValid(oldApproval, currentState)).toBe(false);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('isApprovalValid is false for null/undefined inputs', () => {
    // Pure function — no async or mocks needed
    fc.assert(
      fc.property(
        fc.oneof(fc.constant(null), fc.constant(undefined)),
        fc.oneof(fc.constant(null), fc.constant(undefined)),
        (maybeApproval, maybeState) => {
          // Lazy import the pure function synchronously via require (transpiled by babel)
          const { isApprovalValid } = require('../services/validationService.js');
          expect(isApprovalValid(maybeApproval, maybeState)).toBe(false);
        }
      ),
      { numRuns: 20 }
    );
  });

  test('isApprovalValid pure predicate: matches iff both version IDs equal state pointers', () => {
    // Generate (reqVerId, solVerId) and two distinct "other" IDs that differ from
    // the originals.  We append a suffix to guarantee inequality.
    fc.assert(
      fc.property(
        versionIdArb,
        versionIdArb,
        (reqVerId, solVerId) => {
          const { isApprovalValid } = require('../services/validationService.js');

          // Different IDs are created by appending a known suffix
          const otherReqVerId = reqVerId + '-other';
          const otherSolVerId = solVerId + '-other';

          const approval = {
            requirementVersionId: reqVerId,
            solutionVersionId: solVerId
          };

          // State with matching pointers → valid
          const matchingState = {
            currentRequirementVersionId: reqVerId,
            currentSolutionVersionId: solVerId
          };
          expect(isApprovalValid(approval, matchingState)).toBe(true);

          // State with drifted requirement → invalid
          const driftedReq = {
            currentRequirementVersionId: otherReqVerId,
            currentSolutionVersionId: solVerId
          };
          expect(isApprovalValid(approval, driftedReq)).toBe(false);

          // State with drifted solution → invalid
          const driftedSol = {
            currentRequirementVersionId: reqVerId,
            currentSolutionVersionId: otherSolVerId
          };
          expect(isApprovalValid(approval, driftedSol)).toBe(false);
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Additional guard: recordApproval returns error for invalid inputs
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, ValidationService input validation', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('returns error when issueId is missing', async () => {
    __resetAll();
    await wireInMemoryKvs();
    const { recordApproval } = await import('../services/validationService.js');
    const result = await recordApproval(null, { reviewerId: 'r', decision: 'approved' });
    expect(result.error).toBeDefined();
  });

  test('returns error when reviewerId is missing', async () => {
    __resetAll();
    const store = await wireInMemoryKvs();
    await seedWorkflowState(store, 'issue-x', 'rv-1', 'sv-1');
    const { recordApproval } = await import('../services/validationService.js');
    const result = await recordApproval('issue-x', { decision: 'approved' });
    expect(result.error).toBeDefined();
  });

  test('returns error for invalid decision value', async () => {
    __resetAll();
    const store = await wireInMemoryKvs();
    await seedWorkflowState(store, 'issue-x', 'rv-1', 'sv-1');
    const { recordApproval } = await import('../services/validationService.js');
    const result = await recordApproval('issue-x', { reviewerId: 'r', decision: 'invalid' });
    expect(result.error).toBeDefined();
  });

  test('returns error when no workflow state exists', async () => {
    __resetAll();
    await wireInMemoryKvs();
    const { recordApproval } = await import('../services/validationService.js');
    const result = await recordApproval('nonexistent-issue', {
      reviewerId: 'r',
      decision: 'approved'
    });
    expect(result.error).toBeDefined();
  });

  test('returns error when requirement version is missing from state', async () => {
    __resetAll();
    const store = await wireInMemoryKvs();
    // State without a requirement version
    await seedWorkflowState(store, 'issue-x', null, 'sv-1');
    const { recordApproval } = await import('../services/validationService.js');
    const result = await recordApproval('issue-x', { reviewerId: 'r', decision: 'approved' });
    expect(result.error).toBeDefined();
  });

  test('returns error when solution version is missing from state', async () => {
    __resetAll();
    const store = await wireInMemoryKvs();
    await seedWorkflowState(store, 'issue-x', 'rv-1', null);
    const { recordApproval } = await import('../services/validationService.js');
    const result = await recordApproval('issue-x', { reviewerId: 'r', decision: 'approved' });
    expect(result.error).toBeDefined();
  });
});
