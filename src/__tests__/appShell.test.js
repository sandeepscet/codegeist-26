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
    expect(modal).not.toContain('<Heading size="large">ProductFlow</Heading>');
  });

  test('issue panel does not repeat the ProductFlow title or navigation instruction', () => {
    const panel = fs.readFileSync(path.join(root, 'src/frontend/issuePanel.jsx'), 'utf8');
    expect(panel).not.toContain('<Heading size="small">ProductFlow</Heading>');
    expect(panel).not.toContain('Open the issue action menu and choose');
  });

  test('development handoff offers both Jira comment and description actions', () => {
    const tab = fs.readFileSync(path.join(root, 'src/frontend/components/DevelopmentReadyTab.jsx'), 'utf8');
    expect(tab).toContain('Post to Jira');
    expect(tab).toContain('Update description');
    expect(tab).toContain("invoke('updateHandoffDescription'");
  });

  test('Development Ready identifies when no Figma mockup was required', () => {
    const tab = fs.readFileSync(path.join(root, 'src/frontend/components/DevelopmentReadyTab.jsx'), 'utf8');
    expect(tab).toContain("includes('mockup-not-required')");
    expect(tab).toContain('No Figma required for this issue.');
  });
});
