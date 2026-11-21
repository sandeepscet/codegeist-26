import fc from 'fast-check';
import { __resetAll } from '../__mocks__/@forge/kvs.js';

const validRecommendationArb = fc.record({
  recommendation: fc.constantFrom('reuse', 'configure', 'extend', 'new'),
  rationale: fc.string({ minLength: 1, maxLength: 100 }),
  evidenceKeys: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 5 })
});

describe('Feature: productflow-ai, Product Context properties', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('Property 8: recommendation validation is deterministic', async () => {
    const { validateRecommendation } = await import('../services/aiValidator.js');
    await fc.assert(fc.property(validRecommendationArb, (sample) => {
      const text = JSON.stringify(sample);
      expect(validateRecommendation(text)).toEqual(validateRecommendation(text));
      expect(validateRecommendation(text).valid).toBe(true);
    }), { numRuns: 100 });
  });

  test('Property 9: invalid recommendation writes no workflow or activity record', async () => {
    await fc.assert(fc.asyncProperty(
      fc.string({ minLength: 1, maxLength: 20 }),
      fc.constantFrom('{', '{"recommendation":"unknown","rationale":"x","evidenceKeys":[]}'),
      async (issueId, badJson) => {
        __resetAll();
        const { chat } = await import('../__mocks__/@forge/llm.js');
        chat.mockResolvedValue({ choices: [{ message: { content: badJson } }] });
        const { entity } = await import('../__mocks__/@forge/kvs.js');
        const ws = entity('workflow-state');
        const ah = entity('activity-history');
        const { recommendApproach } = await import('../services/productContextService.js');
        const result = await recommendApproach(issueId, { summary: 'S' }, []);
        expect(result.error).toBeDefined();
        expect(ws.set).not.toHaveBeenCalled();
        expect(ah.set).not.toHaveBeenCalled();
      }
    ), { numRuns: 100 });
  });

  test('Property 15: evidence round-trips in workflow state', async () => {
    await fc.assert(fc.asyncProperty(
      fc.string({ minLength: 1, maxLength: 20 }),
      fc.array(fc.record({ key: fc.string(), summary: fc.string() }), { maxLength: 10 }),
      async (issueId, evidence) => {
        __resetAll();
        const store = {};
        const { entity } = await import('../__mocks__/@forge/kvs.js');
        const ws = entity('workflow-state');
        ws.get.mockImplementation(async () => store.workflow || null);
        ws.set.mockImplementation(async (key, value) => { store.workflow = JSON.parse(JSON.stringify(value)); });
        const ah = entity('activity-history');
        ah.set.mockResolvedValue(undefined);
        const { saveEvidence } = await import('../services/productContextService.js');
        await saveEvidence(issueId, evidence);
        expect(store.workflow.issueId).toBe(issueId);
        expect(store.workflow.selectedEvidence).toEqual(evidence);
      }
    ), { numRuns: 100 });
  });
});
