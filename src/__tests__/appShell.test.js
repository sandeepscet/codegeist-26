import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');

describe('Task 4 app shell', () => {
  test('manifest declares the panel, large issue action, LLM, and seven entities', () => {
    const manifest = fs.readFileSync(path.join(root, 'manifest.yml'), 'utf8');

    expect(manifest).toContain('jira:issuePanel');
    expect(manifest).toContain('jira:issueAction');
    expect(manifest).toContain('viewportSize: large');
    expect(manifest).toContain('render: native');
    expect(manifest).toContain('llm:');

    for (const entity of ['workflow-state', 'requirement-version', 'solution-version', 'mockup-version', 'approval', 'mockup-approval', 'activity-history']) {
      expect(manifest).toContain(`- name: ${entity}`);
    }
  });

  test('workflow modal declares all six workflow tabs', () => {
    const modal = fs.readFileSync(path.join(root, 'src/frontend/workflowModal.jsx'), 'utf8');

    for (const tab of ['Requirement', 'Product Context', 'Solution', 'Validation', 'Mockup/UI', 'Development Ready']) {
      expect(modal).toContain(tab);
    }
  });
});
