/**
 * Property-based tests for Task 9: Solution tab — solution generation,
 * constrained prototype, and rendering.
 *
 * Properties covered:
 *   9.1 — Property 3:  Solution version round-trip identity
 *   9.2 — Property 4:  Solution version growth and immutability
 *   9.3 — Property 10: Prototype and mockup security gate
 *   9.4 — Property 11: Prototype and mockup rendering structure preservation
 */

import fc from 'fast-check';
import { __resetAll } from '../__mocks__/@forge/kvs.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeValidSolution(overrides = {}) {
  return {
    description: 'Implement SSO login flow',
    approach: 'Use OAuth 2.0 with PKCE for secure token exchange',
    keyFeatures: ['SSO redirect', 'Token refresh'],
    technicalConsiderations: ['Needs IdP integration'],
    recommendation: 'new',
    ...overrides
  };
}

/** Build a minimal valid prototype node. */
function makeProtoNode(type = 'text', extraProps = {}, children = []) {
  return { type, props: { text: 'hello', ...extraProps }, children };
}

// ---------------------------------------------------------------------------
// fast-check arbitraries
// ---------------------------------------------------------------------------

/** Generates a valid solution JSON string. */
const validSolutionArb = fc
  .record({
    description: fc.string({ minLength: 1, maxLength: 80 }),
    approach: fc.string({ minLength: 1, maxLength: 120 }),
    keyFeatures: fc.array(fc.string({ minLength: 1, maxLength: 40 }), { minLength: 0, maxLength: 4 }),
    technicalConsiderations: fc.array(fc.string({ minLength: 1, maxLength: 60 }), {
      minLength: 0,
      maxLength: 3
    }),
    recommendation: fc.oneof(
      fc.constant('reuse'),
      fc.constant('configure'),
      fc.constant('extend'),
      fc.constant('new')
    )
  })
  .map((obj) => JSON.stringify(obj));

/** Non-empty printable alphanumeric issue IDs. */
const issueIdArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9_-]/g, 'x') || 'issue-1');

/** Allowed prototype component types. */
const allowedPrototypeTypes = [
  'text', 'heading', 'stack', 'box', 'inline', 'button', 'select',
  'radioGroup', 'checkboxGroup', 'textField', 'textArea', 'image',
  'lozenge', 'tag', 'sectionMessage', 'table', 'chart'
];

const allowedTypeArb = fc.oneof(...allowedPrototypeTypes.map(fc.constant));

/** Generates a valid https image URL. */
const httpsImageUrlArb = fc
  .string({ minLength: 1, maxLength: 40 })
  .map((s) => `https://cdn.atlassian.com/${s.replace(/[^a-zA-Z0-9]/g, 'x')}`);

/** Generates a non-https (insecure) image URL. */
const nonHttpsImageUrlArb = fc
  .oneof(
    fc.string({ minLength: 1, maxLength: 20 }).map((s) => `http://${s}`),
    fc.string({ minLength: 1, maxLength: 20 }).map((s) => `ftp://${s}`),
    fc.string({ minLength: 1, maxLength: 20 }).filter(
      (s) => !s.startsWith('https://')
    )
  );

/**
 * Generates a valid prototype node with no children (leaf node).
 * All props are safe (no html/code/script). Image nodes use https URLs.
 */
const validLeafNodeArb = fc
  .tuple(allowedTypeArb, httpsImageUrlArb)
  .map(([type, imageUrl]) => {
    const props =
      type === 'image'
        ? { url: imageUrl, alt: 'An image' }
        : { text: 'sample content', label: 'sample' };
    return { type, props, children: [] };
  });

/**
 * Generates a valid prototype tree of depth 1–3.
 */
const validProtoTreeArb = fc
  .array(validLeafNodeArb, { minLength: 1, maxLength: 4 })
  .chain((leaves) =>
    allowedTypeArb.map((containerType) => ({
      type: containerType === 'image' ? 'stack' : containerType,
      props: { text: 'root' },
      children: leaves
    }))
  );

// ---------------------------------------------------------------------------
// Mock wiring helpers (mirrors requirementService.test.js pattern)
// ---------------------------------------------------------------------------

async function getEntityMock(name) {
  const { entity } = await import('../__mocks__/@forge/kvs.js');
  return entity(name);
}

async function wireInMemoryKvs() {
  const store = {};

  const svMock = await getEntityMock('solution-version');
  const rvMock = await getEntityMock('requirement-version');
  const wsMock = await getEntityMock('workflow-state');

  for (const mock of [svMock, rvMock, wsMock]) {
    mock.set.mockImplementation(async (key, record) => {
      store[key] = JSON.parse(JSON.stringify(record));
    });
    mock.get.mockImplementation(async (key) =>
      store[key] !== undefined ? JSON.parse(JSON.stringify(store[key])) : null
    );
  }

  return store;
}

// ---------------------------------------------------------------------------
// 9.1 — Property 3: Solution version round-trip identity
//
// For any (issueId, validSolutionJson): generateSolution returns a versionId,
// getSolutionVersion by that id returns a record with the original description
// and matching issueId/versionId.
//
// Validates: Requirements 6.1, 5.7
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 3: Solution version round-trip identity', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('saved solution content is retrievable and equals the original', async () => {
    await fc.assert(
      fc.asyncProperty(issueIdArb, validSolutionArb, async (issueId, solJson) => {
        __resetAll();
        await wireInMemoryKvs();

        const { chat } = await import('../__mocks__/@forge/llm.js');
        chat.mockResolvedValue({ choices: [{ message: { content: solJson } }] });

        const { generateSolution, getSolutionVersion } = await import(
          '../services/solutionService.js'
        );

        const result = await generateSolution(issueId, 'rv-1', [], 'tester');

        expect(result.error).toBeUndefined();
        expect(typeof result.versionId).toBe('string');
        expect(result.versionId.length).toBeGreaterThan(0);

        const retrieved = await getSolutionVersion(issueId, result.versionId);
        expect(retrieved).not.toBeNull();
        expect(retrieved.description).toBe(JSON.parse(solJson).description);
        expect(retrieved.versionId).toBe(result.versionId);
        expect(retrieved.issueId).toBe(issueId);
      }),
      { numRuns: 100 }
    );
  });

  test('omits createdBy when no actor ID is provided', async () => {
    const store = await wireInMemoryKvs();
    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({
      description: 'Solution',
      approach: 'Use existing Jira functionality'
    }) } }] });

    const { generateSolution } = await import('../services/solutionService.js');
    const result = await generateSolution('issue-1', 'req-1', [], undefined);

    expect(result.error).toBeUndefined();
    const record = store[`sv:issue-1:${result.versionId}`];
    expect(record.createdBy).toBeUndefined();
    expect(record.prototypeSchema).toBeUndefined();
    expect(Object.values(record)).not.toContain(null);
  });

  test('prototype generation omits createdBy when no actor ID is provided', async () => {
    const store = await wireInMemoryKvs();
    store['sv:issue-1:solution-1'] = {
      issueId: 'issue-1',
      versionId: 'solution-1',
      description: 'Add a Google sign-in option',
      approach: 'Extend the existing login flow',
      requirementVersionId: 'req-1',
      contextEvidence: [],
      recommendation: 'extend'
    };

    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValue({ choices: [{ message: { content: JSON.stringify(makeProtoNode()) } }] });

    const { generatePrototype } = await import('../services/solutionService.js');
    const result = await generatePrototype('issue-1', 'solution-1', 'req-1', undefined);

    expect(result.error).toBeUndefined();
    const prototypeRecord = Object.values(store).find((record) => record.prototypeSchema);
    expect(prototypeRecord).toBeDefined();
    expect(prototypeRecord.createdBy).toBeUndefined();
    expect(Object.values(prototypeRecord)).not.toContain(null);
  });
});

// ---------------------------------------------------------------------------
// 9.2 — Property 4: Solution version growth and immutability
//
// For any (issueId, array of 2–5 validSolutionJsons):
// N calls to generateSolution produce N distinct versionIds, N distinct
// sv:{issueId}:... keys in the store, and each earlier snapshot is unmodified.
//
// Validates: Requirements 6.2, 6.3, 5.7
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 4: Solution version growth and immutability', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('each generation creates exactly one new version and does not mutate prior records', async () => {
    await fc.assert(
      fc.asyncProperty(
        issueIdArb,
        fc.array(validSolutionArb, { minLength: 2, maxLength: 5 }),
        async (issueId, solJsonArray) => {
          __resetAll();

          const store = {};
          const svSetCalls = [];

          const svMock = await getEntityMock('solution-version');
          const rvMock = await getEntityMock('requirement-version');
          const wsMock = await getEntityMock('workflow-state');

          svMock.set.mockImplementation(async (key, record) => {
            const clone = JSON.parse(JSON.stringify(record));
            store[key] = clone;
            svSetCalls.push({ key, snapshot: clone });
          });
          svMock.get.mockImplementation(async (key) =>
            store[key] ? JSON.parse(JSON.stringify(store[key])) : null
          );
          for (const mock of [rvMock, wsMock]) {
            mock.set.mockImplementation(async (key, record) => {
              store[key] = JSON.parse(JSON.stringify(record));
            });
            mock.get.mockImplementation(async (key) =>
              store[key] ? JSON.parse(JSON.stringify(store[key])) : null
            );
          }

          const { chat } = await import('../__mocks__/@forge/llm.js');
          const { generateSolution } = await import('../services/solutionService.js');

          const versionIds = [];
          for (const solJson of solJsonArray) {
            chat.mockResolvedValueOnce({ choices: [{ message: { content: solJson } }] });
            const res = await generateSolution(issueId, 'rv-1', [], 'u');
            expect(res.error).toBeUndefined();
            versionIds.push(res.versionId);
          }

          // N distinct version keys written to solution-version
          expect(svSetCalls).toHaveLength(solJsonArray.length);
          const keys = svSetCalls.map((c) => c.key);
          expect(new Set(keys).size).toBe(solJsonArray.length);

          // All version IDs are distinct
          expect(new Set(versionIds).size).toBe(solJsonArray.length);

          // Keys are properly scoped with sv: prefix and issueId
          for (const key of keys) {
            expect(key.startsWith(`sv:${issueId}:`)).toBe(true);
          }

          // Each earlier snapshot still equals the current store value (immutability)
          for (const { key, snapshot } of svSetCalls) {
            const current = await svMock.get(key);
            expect(current).toEqual(snapshot);
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 9.3 — Property 10: Prototype and mockup security gate
//
// (a) Invalid prototypes (non-https image URL, unknown type, forbidden prop)
//     → validatePrototype returns { valid: false }
// (b) Valid prototypes (https images, allowed types, no code/html props)
//     → validatePrototype returns { valid: true }
//
// Validates: Requirements 5.6, 5.3
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 10: Prototype and mockup security gate', () => {
  let validatePrototype;

  beforeAll(async () => {
    ({ validatePrototype } = await import('../services/aiValidator.js'));
  });

  test('prototype with non-https image URL is rejected', () => {
    fc.assert(
      fc.property(nonHttpsImageUrlArb, (badUrl) => {
        const badProto = makeProtoNode('image', { url: badUrl });
        const result = validatePrototype(JSON.stringify(badProto));
        expect(result.valid).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
      }),
      { numRuns: 100 }
    );
  });

  test('prototype with unknown component type is rejected', () => {
    const unknownTypes = ['frame', 'html', 'script', 'iframe', 'code', 'div', 'span', 'p'];
    fc.assert(
      fc.property(fc.oneof(...unknownTypes.map(fc.constant)), (badType) => {
        const badProto = makeProtoNode(badType, {});
        const result = validatePrototype(JSON.stringify(badProto));
        expect(result.valid).toBe(false);
      }),
      { numRuns: 50 }
    );
  });

  test('prototype with forbidden prop keys is rejected', () => {
    const forbiddenKeys = ['html', 'code', 'script', 'dangerouslySetInnerHTML'];
    fc.assert(
      fc.property(
        fc.oneof(...forbiddenKeys.map(fc.constant)),
        allowedTypeArb,
        (forbiddenKey, type) => {
          const badProto = { type, props: { [forbiddenKey]: '<script>evil</script>' }, children: [] };
          const result = validatePrototype(JSON.stringify(badProto));
          expect(result.valid).toBe(false);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('valid prototype (safe types, https images, no forbidden props) is accepted', () => {
    fc.assert(
      fc.property(validProtoTreeArb, (tree) => {
        const result = validatePrototype(JSON.stringify(tree));
        expect(result.valid).toBe(true);
        expect(result.data).toBeDefined();
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// 9.4 — Property 11: Prototype and mockup rendering structure preservation
//
// For any valid prototype node tree, validatePrototype returns { valid: true }
// and the validated data preserves the root type and children count.
//
// Validates: Requirements 5.5, 5.2
// ---------------------------------------------------------------------------

describe('Feature: productflow-ai, Property 11: Prototype and mockup rendering structure preservation', () => {
  let validatePrototype;

  beforeAll(async () => {
    ({ validatePrototype } = await import('../services/aiValidator.js'));
  });

  test('validated data preserves root type and children count', () => {
    fc.assert(
      fc.property(validProtoTreeArb, (tree) => {
        const result = validatePrototype(JSON.stringify(tree));
        expect(result.valid).toBe(true);

        const { data } = result;

        // Root type is preserved
        expect(data.type).toBe(tree.type);

        // Children count is preserved (image nodes with valid https urls pass)
        const originalChildCount = Array.isArray(tree.children) ? tree.children.length : 0;
        const validatedChildCount = Array.isArray(data.children) ? data.children.length : 0;
        expect(validatedChildCount).toBe(originalChildCount);
      }),
      { numRuns: 100 }
    );
  });

  test('every node type in validated tree is from the allowed set', () => {
    const allowedSet = new Set([
      'text', 'heading', 'stack', 'box', 'inline', 'button', 'select',
      'radioGroup', 'checkboxGroup', 'textField', 'textArea', 'image',
      'lozenge', 'tag', 'sectionMessage', 'table', 'chart'
    ]);

    function collectTypes(node) {
      if (!node) return [];
      const types = [node.type];
      if (Array.isArray(node.children)) {
        node.children.forEach((c) => types.push(...collectTypes(c)));
      }
      return types;
    }

    fc.assert(
      fc.property(validProtoTreeArb, (tree) => {
        const result = validatePrototype(JSON.stringify(tree));
        expect(result.valid).toBe(true);

        const types = collectTypes(result.data);
        for (const type of types) {
          expect(allowedSet.has(type)).toBe(true);
        }
      }),
      { numRuns: 100 }
    );
  });
});
