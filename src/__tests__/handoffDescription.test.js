import { __resetAll } from '../__mocks__/@forge/kvs.js';

describe('updateIssueDescription', () => {
  beforeEach(() => {
    __resetAll();
    jest.resetModules();
  });

  test('replaces the Jira description with a valid ADF handoff document', async () => {
    const { asUser, requestJira } = await import('../__mocks__/@forge/api.js');
    asUser.mockReturnValue({ requestJira });
    requestJira.mockResolvedValue({ ok: true, status: 204 });

    const { updateIssueDescription } = await import('../services/developmentReadyService.js');
    const result = await updateIssueDescription('issue-1', 'PROJ-1', {
      acceptanceCriteria: ['User can save changes'],
      implementationNotes: 'Use Jira-native fields.',
      openQuestions: [],
      risks: ['Permission checks']
    }, 'account-1');

    expect(result).toEqual({ ok: true });
    expect(requestJira.mock.calls[0][0]).toContain('/rest/api/3/issue/');
    expect(requestJira.mock.calls[0][0]).toContain('PROJ-1');
    expect(requestJira.mock.calls[0][1]).toEqual(expect.objectContaining({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' }
    }));

    const payload = JSON.parse(requestJira.mock.calls[0][1].body);
    expect(payload.fields.description).toMatchObject({ type: 'doc', version: 1 });
    expect(JSON.stringify(payload.fields.description)).toContain('User can save changes');
    expect(JSON.stringify(payload.fields.description)).toContain('Use Jira-native fields.');
    expect(JSON.stringify(payload.fields.description)).toContain('Permission checks');
  });
});
