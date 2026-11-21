import fc from 'fast-check';
import { mergeIssueContext } from '../models/jiraContext.js';

const contextArbitrary = fc.record({
  issueId: fc.string({ minLength: 1, maxLength: 20 }),
  issueKey: fc.string({ minLength: 3, maxLength: 20 }).map((value) => `PF-${value}`),
  projectId: fc.string({ minLength: 1, maxLength: 20 }),
  projectKey: fc.string({ minLength: 2, maxLength: 10 }),
  summary: fc.string({ minLength: 1, maxLength: 100 }),
  description: fc.string({ minLength: 0, maxLength: 300 }),
  status: fc.constantFrom('To Do', 'In Progress', 'In Review', 'Ready for Development')
});

describe('Feature: productflow-ai, Property 16: Issue context extraction round-trip', () => {
  test('preserves platform and Jira issue context values', () => {
    fc.assert(fc.property(contextArbitrary, (sample) => {
      const platformContext = {
        extension: {
          issue: {
            id: sample.issueId,
            key: sample.issueKey,
            projectId: sample.projectId,
            projectKey: sample.projectKey
          },
          project: { id: sample.projectId, key: sample.projectKey }
        }
      };

      const merged = mergeIssueContext(platformContext, {
        fields: {
          summary: sample.summary,
          description: sample.description,
          status: { name: sample.status }
        }
      });

      expect(merged.issueId).toBe(sample.issueId);
      expect(merged.key).toBe(sample.issueKey);
      expect(merged.project).toEqual({ id: sample.projectId, key: sample.projectKey });
      expect(merged.summary).toBe(sample.summary);
      expect(merged.description).toBe(sample.description);
      expect(merged.status).toBe(sample.status);
    }), { numRuns: 100 });
  });
});
