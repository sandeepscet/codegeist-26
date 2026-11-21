/**
 * Property-based tests for Task 5: Requirement tab, AI extraction, and
 * immutable requirement versions.
 *
 * Properties covered:
 *   5.1 — Property 1:  Requirement version round-trip identity
 *   5.2 — Property 2:  Requirement version growth and immutability
 *   5.3 — Property 8:  AI schema gate with deterministic validation
 *   5.4 — Property 9:  AI rejection produces no stored records
 */

import fc from 'fast-check';
import { __resetAll } from '../__mocks__/@forge/kvs.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Builds a minimal valid requirement object. */
function makeValidRequirement(overrides = {}) {
  return {
    summary: 'Allow users to log in with SSO',
    goals: ['Reduce friction', 'Improve security'],
    userStories: [{ asA: 'user', iWant: 'to sign in with SSO', soThat: 'I need fewer passwords' }],
    acceptanceCriteria: ['SSO redirect works'],
    assumptions: ['IdP is configured'],
    constraints: ['Must use OAuth 2.0'],
    ...overrides
  };
}

// ---------------------------------------------------------------------------
// fast-check arbitraries
// ---------------------------------------------------------------------------

/** Generates a valid requirement JSON string. */
const validRequirementArb = fc
  .record({
    summary: fc.string({ minLength: 1, maxLength: 80 }),
    goals: fc.array(fc.string({ minLength: 1, maxLength: 60 }), { minLength: 1, maxLength: 5 }),
    userStories: fc.array(
      fc.record({
        asA: fc.string({ minLength: 1, maxLength: 40 }),
        iWant: fc.string({ minLength: 1, maxLength: 60 }),
        soThat: fc.string({ minLength: 1, maxLength: 60 })
      }),
      { minLength: 1, maxLength: 3 }
    ),
    acceptanceCriteria: fc.array(fc.string({ minLength: 1, maxLength: 80 }), { minLength: 1, maxLength: 5 }),
    assumptions: fc.array(fc.string({ minLength: 1, maxLength: 60 }), { minLength: 0, maxLength: 3 }),
    constraints: fc.array(fc.string({ minLength: 1, maxLength: 60 }), { minLength: 0, maxLength: 3 })
  })
  .map((obj) => JSON.stringify(obj));

/** Generates a non-conforming JSON string (missing required keys). */
const invalidRequirementArb = fc
  .oneof(
    // Random string that is not JSON
    fc.string({ minLength: 0, maxLength: 50 }).filter((s) => {
      try { JSON.parse(s); return false; } catch { return true; }
    }),
    // Valid JSON but NOT a valid requirement (missing required keys)
    fc
      .record({
        foo: fc.string(),
        bar: fc.integer()
      })
      .map((obj) => JSON.stringify(obj)),
    // Array instead of object
    fc.array(fc.integer()).map((a) => JSON.stringify(a)),
    // Object missing at least one required field
    fc
      .subarray(['summary', 'goals', 'userStories', 'acceptanceCriteria', 'assumptions', 'constraints'], {
        minLength: 1,
        maxLength: 5
      })
      .map((keys) => {
        const obj = makeValidRequirement();
        keys.forEach((k) => delete obj[k]);
        return JSON.stringify(obj);
      })
  );

/** Non-empty printable ASCII issue IDs. */
const issueIdArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9_-]/g, 'x') || 'issue-1');

// ---------------------------------------------------------------------------
// Mock wiring helpers
// ---------------------------------------------------------------------------

/**
 * Returns the entity mocks object.  We import the mock directly so we can
 * configure it without going through the module system.
 */
async function getEntityMock(name) {
  const { entity } = await import('../__mocks__/@forge/kvs.js');
  return entity(name);
}

/**
 * Wire the in-memory KVS so that set() stores records and get() retrieves them.
 * Returns a reference to the store map for inspection.
 */
async function wireInMemoryKvs() {
  const store = {};

  // We need a fresh entity mock for each call
  const rvMock = await getEntityMock('requirement-version');
  const wsMock = await getEntityMock('workflow-state');

  rvMock.set.mockImplementation(async (key, record) => {
    store[key] = JSON.parse(JSON.stringify(record)); // deep clone on write
  });
  rvMock.get.mockImplementation(async (key) => {
    return store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null;
  });

  wsMock.set.mockImplementation(async (key, record) => {
    store[key] = JSON.parse(JSON.stringify(record));
  });
  wsMock.get.mockImplementation(async (key) => {
    return store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null;
  });

  return store;
}

// ---------------------------------------------------------------------------
// 5.1 — Property 1: Requirement version round-trip identity
//
// For any (issueId, validRequirementContent), if extractRequirement succeeds,
// then getRequirementVersion(issueId, versionId) returns a record whose
// content deep-equals the parsed validRequirementContent.
//
// Validates: Requirements 3.1, 2.6
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 1: Requirement version round-trip identity', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('saved requirement content is retrievable and equals the original', async () => {
    await fc.assert(
      fc.asyncProperty(issueIdArb, validRequirementArb, async (issueId, reqJson) => {
        __resetAll();

        const store = await wireInMemoryKvs();

        const { chat } = await import('../__mocks__/@forge/llm.js');
        chat.mockResolvedValue({ choices: [{ message: { content: reqJson } }] });

        const { extractRequirement, getRequirementVersion } = await import(
          '../services/requirementService.js'
        );

        const result = await extractRequirement(issueId, { summary: 'S', description: 'D' }, '', 'tester');

        // If the requirement was valid it should have a versionId
        expect(result.error).toBeUndefined();
        expect(typeof result.versionId).toBe('string');
        expect(result.versionId.length).toBeGreaterThan(0);

        const retrieved = await getRequirementVersion(issueId, result.versionId);
        expect(retrieved).not.toBeNull();
        expect(retrieved.content).toEqual(JSON.parse(reqJson));
        expect(retrieved.versionId).toBe(result.versionId);
        expect(retrieved.issueId).toBe(issueId);
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 5.2 — Property 2: Requirement version growth and immutability
//
// After N extractions on the same issueId, there are exactly N distinct version
// records, and no previously stored record was mutated.
//
// Validates: Requirements 3.2, 3.3, 2.6
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 2: Requirement version growth and immutability', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('each extraction creates exactly one new version and does not mutate prior records', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        fc.array(validRequirementArb, { minLength: 2, maxLength: 5 }),
        async (issueId, reqJsonArray) => {
          __resetAll();

          const store = {};
          const rvSetCalls = []; // track keys + clones at write-time

          const rvMock = await getEntityMock('requirement-version');
          const wsMock = await getEntityMock('workflow-state');

          rvMock.set.mockImplementation(async (key, record) => {
            const clone = JSON.parse(JSON.stringify(record));
            store[key] = clone;
            rvSetCalls.push({ key, snapshot: clone });
          });
          rvMock.get.mockImplementation(async (key) =>
            store[key] ? JSON.parse(JSON.stringify(store[key])) : null
          );
          wsMock.set.mockImplementation(async (key, record) => {
            store[key] = JSON.parse(JSON.stringify(record));
          });
          wsMock.get.mockImplementation(async (key) =>
            store[key] ? JSON.parse(JSON.stringify(store[key])) : null
          );

          const { chat } = await import('../__mocks__/@forge/llm.js');
          const { extractRequirement } = await import('../services/requirementService.js');

          const versionIds = [];
          for (const reqJson of reqJsonArray) {
            chat.mockResolvedValueOnce({ choices: [{ message: { content: reqJson } }] });
            const res = await extractRequirement(issueId, { summary: 'S', description: 'D' }, '', 'u');
            expect(res.error).toBeUndefined();
            versionIds.push(res.versionId);
          }

          // N distinct version keys were written to requirement-version
          expect(rvSetCalls).toHaveLength(reqJsonArray.length);
          const keys = rvSetCalls.map((c) => c.key);
          const uniqueKeys = new Set(keys);
          expect(uniqueKeys.size).toBe(reqJsonArray.length);

          // All version IDs are distinct
          expect(new Set(versionIds).size).toBe(reqJsonArray.length);

          // Each earlier snapshot still equals what is currently in the store
          for (const { key, snapshot } of rvSetCalls) {
            const current = await rvMock.get(key);
            expect(current).toEqual(snapshot);
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 5.3 — Property 8: AI schema gate with deterministic validation
//
// (a) Non-conforming JSON → validateRequirement returns { valid: false }
// (b) Conforming JSON     → validateRequirement returns { valid: true, data }
// (c) Determinism: calling twice with the same input returns the same result
//
// Validates: Requirements 11.1, 2.4
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 8: AI schema gate with deterministic validation', () => {
  // validateRequirement is pure — no need to reset mocks
  let validateRequirement;

  beforeAll(async () => {
    ({ validateRequirement } = await import('../services/aiValidator.js'));
  });

  test('non-conforming text always produces { valid: false }', () => {
    fc.assert(
      fc.property(invalidRequirementArb, (text) => {
        const result = validateRequirement(text);
        expect(result.valid).toBe(false);
        expect(Array.isArray(result.errors)).toBe(true);
        expect(result.errors.length).toBeGreaterThan(0);
      }),
      { numRuns: 100 }
    );
  });

  test('conforming JSON always produces { valid: true, data }', () => {
    fc.assert(
      fc.property(validRequirementArb, (text) => {
        const result = validateRequirement(text);
        expect(result.valid).toBe(true);
        expect(result.data).toEqual(JSON.parse(text));
      }),
      { numRuns: 100 }
    );
  });

  test('validation is deterministic: same input always gives same result', () => {
    fc.assert(
      fc.property(
        fc.oneof(validRequirementArb, invalidRequirementArb),
        (text) => {
          const r1 = validateRequirement(text);
          const r2 = validateRequirement(text);
          expect(r1.valid).toBe(r2.valid);
          if (!r1.valid) {
            expect(r1.errors).toEqual(r2.errors);
          } else {
            expect(r1.data).toEqual(r2.data);
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 5.4 — Property 9: AI rejection produces no stored records
//
// When validateRequirement returns { valid: false }, extractRequirement
// returns { error: ... } and zero kvs.set() calls are made on the
// requirement-version entity.
//
// Validates: Requirements 11.2, 2.5
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 9: AI rejection produces no stored records', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('invalid LLM output causes no requirement-version set() call', async () => {
    await fc.assert(
      fc.asyncProperty(issueIdArb, invalidRequirementArb, async (issueId, badJson) => {
        __resetAll();

        const rvMock = await getEntityMock('requirement-version');
        const wsMock = await getEntityMock('workflow-state');

        // workflow-state may be read; wire get to return null
        wsMock.get.mockResolvedValue(null);
        wsMock.set.mockResolvedValue(undefined);

        const { chat } = await import('../__mocks__/@forge/llm.js');
        chat.mockResolvedValue({ choices: [{ message: { content: badJson } }] });

        const { extractRequirement } = await import('../services/requirementService.js');
        const result = await extractRequirement(
          issueId,
          { summary: 'S', description: 'D' },
          '',
          'tester'
        );

        expect(result.error).toBeDefined();
        expect(typeof result.error).toBe('string');
        expect(result.versionId).toBeUndefined();

        // The critical assertion: requirement-version entity was never written
        expect(rvMock.set).not.toHaveBeenCalled();
      }),
      { numRuns: 100 }
    );
  });
});
