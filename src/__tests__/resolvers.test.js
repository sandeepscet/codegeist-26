import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');

describe('Task 4 resolver shell', () => {
  test('resolver layer declares issue context and workflow state handlers', () => {
    const resolver = fs.readFileSync(path.join(root, 'src/resolvers/index.js'), 'utf8');
    expect(resolver).toContain("resolver.define('getIssueContext'");
    expect(resolver).toContain("resolver.define('getWorkflowState'");
  });

  test('Jira context service fetches issue fields through Forge API', () => {
    const service = fs.readFileSync(path.join(root, 'src/services/jiraContextService.js'), 'utf8');
    expect(service).toContain('@forge/api');
    expect(service).toContain('/rest/api/3/issue/');
    expect(service).toContain('summary,description,status');
  });
});
