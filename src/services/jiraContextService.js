import { asUser, route } from '@forge/api';
import { mergeIssueContext } from '../models/jiraContext.js';

export async function getJiraIssueContext(platformContext) {
  const issue = platformContext?.extension?.issue || {};
  const key = issue.key || platformContext?.issue?.key;
  if (!key) throw new Error('Unable to determine Jira issue key');

  const response = await asUser().requestJira(
    route`/rest/api/3/issue/${key}?fields=summary,description,status`
  );

  if (!response.ok) {
    throw new Error(`Unable to read Jira issue ${key}: HTTP ${response.status}`);
  }

  const issueFields = await response.json();
  return mergeIssueContext(platformContext, issueFields);
}
