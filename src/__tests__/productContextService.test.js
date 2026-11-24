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

  test('Jira evidence search uses the enhanced JQL search endpoint', async () => {
    const { requestJira } = await import('@forge/api');
    requestJira.mockResolvedValue({
      ok: true,
      json: async () => ({
        issues: [{
          key: 'AUTH-42',
          fields: {
            summary: 'Add Google sign-in',
            description: 'Support Google authentication.',
            status: { name: 'Done' },
            issuetype: { name: 'Story' }
          }
        }]
      })
    });

    const { searchProductContext } = await import('../services/productContextService.js');
    const result = await searchProductContext('10001', 'text ~ "Google sign-in"', 'AUTH-1');

    const [requestUrl] = requestJira.mock.calls[0];
    const [requestPath, queryString] = requestUrl.split('?');
    const searchParams = new URLSearchParams(queryString);
    expect(requestPath).toBe('/rest/api/3/search/jql');
    expect(searchParams.get('jql')).toBe('text ~ "Google sign-in"');
    expect(searchParams.get('fields')).toBe('summary,description,status,issuetype');
    expect(searchParams.get('maxResults')).toBe('20');
    expect(result).toEqual({
      issues: [{
        key: 'AUTH-42',
        summary: 'Add Google sign-in',
        description: 'Support Google authentication.',
        status: 'Done',
        type: 'Story'
      }]
    });
  });

  test('plain Jira search terms are converted to text JQL', async () => {
    const { requestJira } = await import('@forge/api');
    requestJira.mockResolvedValue({ ok: true, json: async () => ({ issues: [] }) });

    const { searchProductContext } = await import('../services/productContextService.js');
    await searchProductContext('10001', 'Google sign-in', 'AUTH-1');

    const [requestUrl] = requestJira.mock.calls[0];
    const searchParams = new URLSearchParams(requestUrl.split('?')[1]);
    expect(searchParams.get('jql')).toBe('text ~ "Google sign-in"');
  });

  test('Jira search includes API validation details on failure', async () => {
    const { requestJira } = await import('@forge/api');
    requestJira.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ errorMessages: ['Invalid JQL: unknown field'] })
    });

    const { searchProductContext } = await import('../services/productContextService.js');
    const result = await searchProductContext('10001', 'project = AUTH', 'AUTH-1');

    expect(result.error).toContain('HTTP 400');
    expect(result.error).toContain('Invalid JQL: unknown field');
  });

  test('Confluence evidence search uses an authenticated Forge route', async () => {
    const { requestConfluence } = await import('@forge/api');
    requestConfluence.mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [{
          id: '100001',
          title: 'Identity Provider Standard',
          excerpt: 'Require proof before linking accounts.',
          url: '/wiki/spaces/PLAT/pages/100001'
        }]
      })
    });

    const { searchConfluenceEvidence } = await import('../services/productContextService.js');
    const result = await searchConfluenceEvidence('text ~ "Identity Provider"');

    expect(requestConfluence).toHaveBeenCalledTimes(1);
    const [requestUrl] = requestConfluence.mock.calls[0];
    expect(requestUrl.startsWith('/wiki/rest/api/search?')).toBe(true);
    const queryString = requestUrl.split('?')[1];
    expect(new URLSearchParams(queryString).get('cql')).toBe('text ~ "Identity Provider"');
    expect(result.pages).toEqual([{
      id: '100001',
      title: 'Identity Provider Standard',
      excerpt: 'Require proof before linking accounts.',
      url: '/wiki/spaces/PLAT/pages/100001'
    }]);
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
