/**
 * Tests for Task 11: Mockup/UI tab, mockup approval, and Rovo banner.
 *
 * Subtask 11.6 — Assert the Rovo_Banner SectionMessage renders with
 * appearance="info" and text "Use Rovo to build the feature".
 *
 * Also covers service-level unit tests for MockupService:
 *   - generateMockup gated on valid approval
 *   - recordMockupApproval bound to current mockup version
 *   - isMockupApprovalValid validity predicate
 *   - saveMockupVersion immutable write
 *
 * Validates: Requirements 8.1–8.14, 9.7
 */

import fs from 'node:fs';
import path from 'node:path';
import { __resetAll } from '../__mocks__/@forge/kvs.js';

const root = path.resolve(__dirname, '../..');

// ---------------------------------------------------------------------------
// 11.6 — Rovo_Banner assertion
//
// Asserts the DevelopmentReadyTab component source contains a SectionMessage
// with appearance="info" and the exact text "Use Rovo to build the feature".
// This matches the static-analysis pattern used in the existing test suite
// (appShell.test.js) which is the established approach for JSX UI assertions.
//
// Validates: Requirements 9.7
// ---------------------------------------------------------------------------

describe('Task 11.6 — Rovo_Banner SectionMessage', () => {
  let source;

  beforeAll(() => {
    const tabPath = path.join(
      root,
      'src/frontend/components/DevelopmentReadyTab.jsx'
    );
    source = fs.readFileSync(tabPath, 'utf8');
  });

  test('DevelopmentReadyTab renders a SectionMessage with appearance="info"', () => {
    expect(source).toContain('SectionMessage');
    expect(source).toContain('appearance="info"');
  });

  test('Rovo_Banner contains the required message text', () => {
    expect(source).toContain('Use Rovo to build the feature');
  });

  test('SectionMessage with appearance="info" is co-located with the Rovo message', () => {
    // Find the appearance="info" SectionMessage block and verify the Rovo
    // text appears within reasonable proximity (within 5 lines).
    const lines = source.split('\n');
    const infoIdx = lines.findIndex((l) => l.includes('appearance="info"'));
    const rovoIdx = lines.findIndex((l) => l.includes('Use Rovo to build the feature'));
    expect(infoIdx).toBeGreaterThanOrEqual(0);
    expect(rovoIdx).toBeGreaterThanOrEqual(0);
    expect(Math.abs(rovoIdx - infoIdx)).toBeLessThanOrEqual(5);
  });
});

// ---------------------------------------------------------------------------
// MockupService unit tests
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

describe('MockupService — isMockupApprovalValid', () => {
  test('returns true when mockupVersionId matches currentMockupVersionId', async () => {
    const { isMockupApprovalValid } = await import('../services/mockupService.js');
    const approval = { mockupVersionId: 'mv-abc' };
    const state    = { currentMockupVersionId: 'mv-abc' };
    expect(isMockupApprovalValid(approval, state)).toBe(true);
  });

  test('returns false when mockupVersionId does not match currentMockupVersionId', async () => {
    const { isMockupApprovalValid } = await import('../services/mockupService.js');
    const approval = { mockupVersionId: 'mv-old' };
    const state    = { currentMockupVersionId: 'mv-new' };
    expect(isMockupApprovalValid(approval, state)).toBe(false);
  });

  test('returns false for null approval', async () => {
    const { isMockupApprovalValid } = await import('../services/mockupService.js');
    expect(isMockupApprovalValid(null, { currentMockupVersionId: 'mv-1' })).toBe(false);
  });

  test('returns false for null workflowState', async () => {
    const { isMockupApprovalValid } = await import('../services/mockupService.js');
    expect(isMockupApprovalValid({ mockupVersionId: 'mv-1' }, null)).toBe(false);
  });
});

describe('MockupService — generateMockup gating', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('returns error when no workflow state exists', async () => {
    const store = {};
    await (await wireInMemoryStore(store, 'workflow-state'))();
    const { generateMockup } = await import('../services/mockupService.js');
    const result = await generateMockup('issue-1', 'user');
    expect(result.error).toMatch(/No workflow state/i);
  });

  test('returns error when no currentRequirementVersionId', async () => {
    __resetAll();
    jest.resetModules();
    const store = {};
    await (await wireInMemoryStore(store,
      'workflow-state', 'approval', 'requirement-version', 'solution-version', 'mockup-version'
    ))();

    // Set up a workflow state without a requirement version
    const wsMock = await getEntityMock('workflow-state');
    wsMock.get.mockResolvedValue({
      issueId: 'issue-1',
      currentRequirementVersionId: null,
      currentSolutionVersionId: 'sv-1',
      currentApprovalId: 'ap-1'
    });

    const { generateMockup } = await import('../services/mockupService.js');
    const result = await generateMockup('issue-1', 'user');
    expect(result.error).toMatch(/requirement version/i);
  });

  test('returns error when no currentSolutionVersionId', async () => {
    __resetAll();
    jest.resetModules();
    const wsMock = await getEntityMock('workflow-state');
    wsMock.get.mockResolvedValue({
      issueId: 'issue-1',
      currentRequirementVersionId: 'rv-1',
      currentSolutionVersionId: null,
      currentApprovalId: 'ap-1'
    });

    const { generateMockup } = await import('../services/mockupService.js');
    const result = await generateMockup('issue-1', 'user');
    expect(result.error).toMatch(/solution version/i);
  });

  test('returns error when no currentApprovalId', async () => {
    __resetAll();
    jest.resetModules();
    const wsMock = await getEntityMock('workflow-state');
    wsMock.get.mockResolvedValue({
      issueId: 'issue-1',
      currentRequirementVersionId: 'rv-1',
      currentSolutionVersionId: 'sv-1',
      currentApprovalId: null
    });

    const { generateMockup } = await import('../services/mockupService.js');
    const result = await generateMockup('issue-1', 'user');
    expect(result.error).toMatch(/approval/i);
  });

  test('returns error when approval is not valid for current versions', async () => {
    __resetAll();
    jest.resetModules();
    const store = {};

    const wsMock = await getEntityMock('workflow-state');
    const apMock = await getEntityMock('approval');

    wsMock.get.mockResolvedValue({
      issueId: 'issue-1',
      currentRequirementVersionId: 'rv-new',
      currentSolutionVersionId: 'sv-new',
      currentApprovalId: 'ap-1'
    });

    // approval references old versions — drift invalidation case (Req 8.13)
    apMock.get.mockResolvedValue({
      approvalId: 'ap-1',
      requirementVersionId: 'rv-old',
      solutionVersionId: 'sv-old',
      decision: 'approved'
    });

    // wire remaining mocks
    for (const name of ['requirement-version', 'solution-version', 'mockup-version']) {
      const m = await getEntityMock(name);
      m.get.mockResolvedValue(null);
      m.set.mockImplementation(async (key, record) => { store[key] = record; });
    }

    const { generateMockup } = await import('../services/mockupService.js');
    const result = await generateMockup('issue-1', 'user');
    expect(result.error).toMatch(/not valid/i);
  });

  test('succeeds and stores an immutable mockup-version record when approval is valid', async () => {
    __resetAll();
    jest.resetModules();
    const store = {};

    const wsMock  = await getEntityMock('workflow-state');
    const apMock  = await getEntityMock('approval');
    const rvMock  = await getEntityMock('requirement-version');
    const svMock  = await getEntityMock('solution-version');
    const mvMock  = await getEntityMock('mockup-version');

    const wsState = {
      issueId: 'issue-1',
      currentRequirementVersionId: 'rv-1',
      currentSolutionVersionId: 'sv-1',
      currentApprovalId: 'ap-1',
      completedSteps: ['mockup-not-required']
    };

    // wsMock.get is called multiple times; return current state each time
    wsMock.get.mockImplementation(async () => ({ ...wsState }));
    wsMock.set.mockImplementation(async (key, record) => {
      Object.assign(wsState, record);
      store[key] = JSON.parse(JSON.stringify(record));
    });

    apMock.get.mockResolvedValue({
      approvalId: 'ap-1',
      requirementVersionId: 'rv-1',
      solutionVersionId: 'sv-1',
      decision: 'approved',
      feedback: 'looks good'
    });

    rvMock.get.mockResolvedValue({
      versionId: 'rv-1',
      content: { summary: 'Test req', goals: [], acceptanceCriteria: [] }
    });

    svMock.get.mockResolvedValue({
      versionId: 'sv-1',
      description: 'Test solution',
      approach: 'Standard approach'
    });

    // Record the mockup-version write
    const mvSetCalls = [];
    mvMock.set.mockImplementation(async (key, record) => {
      store[key] = JSON.parse(JSON.stringify(record));
      mvSetCalls.push({ key, record: JSON.parse(JSON.stringify(record)) });
    });
    mvMock.get.mockImplementation(async (key) =>
      store[key] ? JSON.parse(JSON.stringify(store[key])) : null
    );

    // Mock a valid mockup schema returned by the LLM
    const validMockupSchema = JSON.stringify({
      type: 'stack',
      props: { gap: '2' },
      children: [
        { type: 'heading', props: { level: 2, text: 'Dashboard UI' }, children: [] },
        { type: 'button', props: { label: 'Save' }, children: [] }
      ]
    });

    const { chat } = await import('../__mocks__/@forge/llm.js');
    chat.mockResolvedValue({ choices: [{ message: { content: validMockupSchema } }] });

    const { generateMockup, getMockupVersion } = await import('../services/mockupService.js');
    const result = await generateMockup('issue-1', 'tester');

    expect(result.error).toBeUndefined();
    expect(typeof result.mockupVersionId).toBe('string');
    expect(result.mockupVersionId.length).toBeGreaterThan(0);
    expect(result.mockupSchema).toEqual(JSON.parse(validMockupSchema));

    // Exactly one mockup-version record was written
    expect(mvSetCalls).toHaveLength(1);
    expect(mvSetCalls[0].key).toBe(`mv:issue-1:${result.mockupVersionId}`);

    // The stored record carries the correct version links
    const storedRecord = mvSetCalls[0].record;
    expect(storedRecord.issueId).toBe('issue-1');
    expect(storedRecord.requirementVersionId).toBe('rv-1');
    expect(storedRecord.solutionVersionId).toBe('sv-1');
    expect(storedRecord.mockupSchema).toEqual(JSON.parse(validMockupSchema));

    // The workflow-state pointer was updated
    expect(wsState.currentMockupVersionId).toBe(result.mockupVersionId);
  });
});

describe('MockupService — recordMockupApproval', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('records approval bound to exact current mockupVersionId', async () => {
    const store = {};
    const mockupVersionId = 'mv-123';

    const wsMock  = await getEntityMock('workflow-state');
    const maMock  = await getEntityMock('mockup-approval');

    const wsState = {
      issueId: 'issue-2',
      currentMockupVersionId: mockupVersionId,
      currentMockupApprovalId: null
    };

    wsMock.get.mockImplementation(async () => ({ ...wsState }));
    wsMock.set.mockImplementation(async (key, record) => {
      Object.assign(wsState, record);
    });

    const maSetCalls = [];
    maMock.set.mockImplementation(async (key, record) => {
      store[key] = JSON.parse(JSON.stringify(record));
      maSetCalls.push({ key, record: JSON.parse(JSON.stringify(record)) });
    });

    const { recordMockupApproval } = await import('../services/mockupService.js');
    const result = await recordMockupApproval('issue-2', {
      reviewerId: 'reviewer-1',
      reviewerName: 'Alice',
      decision: 'approved',
      feedback: 'Great mockup!'
    });

    expect(result.error).toBeUndefined();
    expect(typeof result.approvalId).toBe('string');

    // Approval record bound to exact mockupVersionId (Req 8.11)
    expect(maSetCalls).toHaveLength(1);
    const storedApproval = maSetCalls[0].record;
    expect(storedApproval.mockupVersionId).toBe(mockupVersionId);
    expect(storedApproval.reviewerId).toBe('reviewer-1');
    expect(storedApproval.decision).toBe('approved');
    expect(storedApproval.feedback).toBe('Great mockup!');

    // Workflow state pointer updated (Req 8.11)
    expect(wsState.currentMockupApprovalId).toBe(result.approvalId);
  });

  test('returns error for invalid decision value', async () => {
    __resetAll();
    jest.resetModules();

    const wsMock = await getEntityMock('workflow-state');
    wsMock.get.mockResolvedValue({ currentMockupVersionId: 'mv-1' });

    const { recordMockupApproval } = await import('../services/mockupService.js');
    const result = await recordMockupApproval('issue-2', {
      reviewerId: 'r1',
      decision: 'maybe'
    });
    expect(result.error).toMatch(/approved.*change_requested/i);
  });

  test('returns error when no currentMockupVersionId exists', async () => {
    __resetAll();
    jest.resetModules();

    const wsMock = await getEntityMock('workflow-state');
    wsMock.get.mockResolvedValue({
      issueId: 'issue-3',
      currentMockupVersionId: null
    });

    const { recordMockupApproval } = await import('../services/mockupService.js');
    const result = await recordMockupApproval('issue-3', {
      reviewerId: 'r1',
      decision: 'approved'
    });
    expect(result.error).toMatch(/mockup version/i);
  });

  test('records change_requested bound to exact mockupVersionId', async () => {
    __resetAll();
    jest.resetModules();
    const store = {};

    const wsMock  = await getEntityMock('workflow-state');
    const maMock  = await getEntityMock('mockup-approval');

    const wsState = { currentMockupVersionId: 'mv-456', currentMockupApprovalId: null };
    wsMock.get.mockImplementation(async () => ({ ...wsState }));
    wsMock.set.mockImplementation(async (_, record) => Object.assign(wsState, record));

    maMock.set.mockImplementation(async (key, record) => { store[key] = record; });

    const { recordMockupApproval } = await import('../services/mockupService.js');
    const result = await recordMockupApproval('issue-4', {
      reviewerId: 'r2',
      decision: 'change_requested',
      feedback: 'Revise the layout'
    });

    expect(result.error).toBeUndefined();
    const storedKey = `ma:issue-4:${result.approvalId}`;
    expect(store[storedKey].decision).toBe('change_requested');
    expect(store[storedKey].mockupVersionId).toBe('mv-456');
  });
});

describe('MockupService — saveMockupVersion', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('creates a new immutable Mockup_Version record', async () => {
    const store = {};

    const mvMock = await getEntityMock('mockup-version');
    const wsMock = await getEntityMock('workflow-state');

    const wsState = { issueId: 'issue-5', currentMockupVersionId: null };

    mvMock.set.mockImplementation(async (key, record) => { store[key] = JSON.parse(JSON.stringify(record)); });
    mvMock.get.mockImplementation(async (key) => store[key] || null);
    wsMock.get.mockImplementation(async () => ({ ...wsState }));
    wsMock.set.mockImplementation(async (_, record) => Object.assign(wsState, record));

    const { saveMockupVersion, getMockupVersion } = await import('../services/mockupService.js');
    const mockupData = {
      requirementVersionId: 'rv-1',
      solutionVersionId: 'sv-1',
      mockupSchema: { type: 'stack', props: {}, children: [] },
      notes: 'Manual edit'
    };

    const result = await saveMockupVersion('issue-5', mockupData, 'user-1');
    expect(result.error).toBeUndefined();
    expect(typeof result.versionId).toBe('string');

    const retrieved = await getMockupVersion('issue-5', result.versionId);
    expect(retrieved).not.toBeNull();
    expect(retrieved.issueId).toBe('issue-5');
    expect(retrieved.requirementVersionId).toBe('rv-1');
    expect(retrieved.solutionVersionId).toBe('sv-1');
    expect(retrieved.versionId).toBe(result.versionId);
    expect(wsState.currentMockupVersionId).toBe(result.versionId);
  });
});

describe('MockupService — completeMockupStep', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  async function setupReadyStore() {
    const store = {};
    await (await wireInMemoryStore(
      store,
      'workflow-state', 'approval', 'mockup-version', 'mockup-approval', 'activity-history'
    ))();
    store['ws:issue-ready:current'] = {
      issueId: 'issue-ready',
      currentRequirementVersionId: 'rv-1',
      currentSolutionVersionId: 'sv-1',
      currentApprovalId: 'ap-1'
    };
    store['ap:issue-ready:ap-1'] = {
      issueId: 'issue-ready',
      approvalId: 'ap-1',
      requirementVersionId: 'rv-1',
      solutionVersionId: 'sv-1',
      decision: 'approved'
    };
    return store;
  }

  test('saves and approves an HTTPS design link', async () => {
    const store = await setupReadyStore();
    const { completeMockupStep } = await import('../services/mockupService.js');

    const result = await completeMockupStep(
      'issue-ready',
      { mockupUrl: 'https://www.figma.com/design/example' },
      'account-1'
    );

    expect(result.error).toBeUndefined();
    expect(result.mockupUrl).toBe('https://www.figma.com/design/example');
    expect(store[`mv:issue-ready:${result.mockupVersionId}`].notes).toContain(result.mockupUrl);
    expect(store[`ma:issue-ready:${result.approvalId}`]).toMatchObject({
      decision: 'approved',
      mockupVersionId: result.mockupVersionId,
      reviewerId: 'account-1'
    });
    expect(store['ws:issue-ready:current'].completedSteps).not.toContain('mockup-not-required');
    expect(store['ws:issue-ready:current'].currentMockupApprovalId).toBe(result.approvalId);
  });

  test('records an explicit no-Figma-required approval', async () => {
    const store = await setupReadyStore();
    const { completeMockupStep } = await import('../services/mockupService.js');

    const result = await completeMockupStep(
      'issue-ready',
      { noMockupRequired: true },
      'account-1'
    );

    expect(result.error).toBeUndefined();
    expect(result.noMockupRequired).toBe(true);
    expect(store[`mv:issue-ready:${result.mockupVersionId}`].notes).toBe('No Figma mockup required');
    expect(store[`ma:issue-ready:${result.approvalId}`].decision).toBe('approved');
    expect(store['ws:issue-ready:current'].completedSteps).toContain('mockup-not-required');
  });

  test('rejects non-HTTPS mockup links before writing records', async () => {
    const store = await setupReadyStore();
    const { completeMockupStep } = await import('../services/mockupService.js');

    const result = await completeMockupStep('issue-ready', { mockupUrl: 'http://example.com' }, 'account-1');

    expect(result.error).toMatch(/HTTPS/);
    expect(Object.keys(store).filter((key) => key.startsWith('mv:'))).toHaveLength(0);
    expect(Object.keys(store).filter((key) => key.startsWith('ma:'))).toHaveLength(0);
  });
});

describe('MockupUiTab — component source inspection', () => {
  let source;

  beforeAll(() => {
    const tabPath = path.join(
      root,
      'src/frontend/components/MockupUiTab.jsx'
    );
    source = fs.readFileSync(tabPath, 'utf8');
  });

  test('displays Requirement_Version identifier (Req 8.1)', () => {
    expect(source).toContain('requirementVersionId');
    expect(source).toContain('Requirement version');
  });

  test('displays Solution_Version identifier (Req 8.1)', () => {
    expect(source).toContain('solutionVersionId');
    expect(source).toContain('Solution version');
  });

  test('provides design-link approval and no-Figma-required actions', () => {
    expect(source).toContain('Figma or design tool link');
    expect(source).toContain('Approve design link');
    expect(source).toContain('No Figma required');
    expect(source).toContain("invoke('completeMockupStep'");
  });

  test('refreshes state and moves to the next step after completion', () => {
    expect(source).toContain('refreshWorkflowState?.()');
    expect(source).toContain('onContinue?.()');
  });
});
