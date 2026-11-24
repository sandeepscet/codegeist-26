import { asUser, route } from '@forge/api';
import { callAi } from './aiService.js';
import { validateRecommendation } from './aiValidator.js';
import { updateWorkflowState } from './storageService.js';
import { appendActivity } from './activityService.js';

function escapeJqlString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function toJql(query, fallback) {
  const value = (query || '').trim() || fallback;
  const looksLikeJql = /^[\w."-]+\s*(?:!=|!~|>=|<=|=|~|>|<|\b(?:NOT\s+IN|IN|IS\s+NOT|IS|WAS|CHANGED)\b)/i.test(value);
  return looksLikeJql ? value : `text ~ "${escapeJqlString(value)}"`;
}

/** Search Jira issues for evidence using JQL. */
export async function searchProductContext(issueId, jql, issueKey) {
  const query = toJql(jql, String(issueKey || issueId || ''));
  const searchParams = new URLSearchParams({
    jql: query,
    fields: 'summary,description,status,issuetype',
    maxResults: '20'
  });
  try {
    const response = await asUser().requestJira(route`/rest/api/3/search/jql?${searchParams}`);
    if (!response?.ok) {
      let detail = '';
      try {
        const errorBody = await response.json();
        const messages = [
          ...(Array.isArray(errorBody?.errorMessages) ? errorBody.errorMessages : []),
          ...Object.values(errorBody?.errors || {})
        ].filter((message) => typeof message === 'string' && message.trim());
        detail = messages.join('; ');
      } catch (_) {}
      const status = response?.status || 'unknown';
      return { issues: [], error: `Jira search failed: HTTP ${status}${detail ? ` — ${detail}` : ''}` };
    }
    const data = await response.json();
    const issues = (data.issues || []).map((issue) => ({
      key: issue.key,
      summary: issue.fields?.summary || '',
      description: typeof issue.fields?.description === 'string' ? issue.fields.description : '',
      status: issue.fields?.status?.name || '',
      type: issue.fields?.issuetype?.name || ''
    }));
    return { issues };
  } catch (error) {
    return { issues: [], error: error.message || 'Jira search failed' };
  }
}

/**
 * Search Confluence only when a CQL query is explicitly configured.
 * Missing configuration or unavailable permissions silently returns no evidence.
 */
export async function searchConfluenceEvidence(cql) {
  if (!cql?.trim()) return { pages: [] };
  const searchParams = new URLSearchParams({ cql: cql.trim(), limit: '20' });
  try {
    const response = await asUser().requestConfluence(route`/wiki/rest/api/search?${searchParams}`);
    if (!response?.ok) return { pages: [] };
    const data = await response.json();
    const pages = (data.results || []).map((page) => ({
      id: page.id || page.content?.id,
      title: page.title || page.content?.title || '',
      excerpt: page.excerpt || '',
      url: page.url || page._links?.webui || ''
    }));
    return { pages };
  } catch (_) {
    return { pages: [] };
  }
}

/** Persist selected Jira/Confluence evidence in workflow state. */
export async function saveEvidence(issueId, evidence) {
  if (!issueId) return { error: 'issueId is required' };
  const selectedEvidence = Array.isArray(evidence) ? evidence : [];
  await updateWorkflowState(issueId, { selectedEvidence });
  try {
    await appendActivity(issueId, 'product_context_saved', null, { evidenceCount: selectedEvidence.length });
  } catch (_) {}
  return { ok: true, evidence: selectedEvidence };
}

/** Generate and validate a reuse/configure/extend/new recommendation. */
export async function recommendApproach(issueId, requirementContent, evidence) {
  if (!issueId) return { error: 'issueId is required' };
  const evidenceText = (Array.isArray(evidence) ? evidence : [])
    .map((item) => `- ${item.summary || item.title || item.excerpt || JSON.stringify(item)}`)
    .join('\n') || 'No evidence supplied.';
  const prompt = [
    'Recommend one product approach: reuse, configure, extend, or new.',
    'Return ONLY valid JSON matching:',
    '{"recommendation":"reuse|configure|extend|new","rationale":"<grounded rationale>","evidenceKeys":["<key or title>"]}',
    '',
    `Requirement: ${requirementContent?.summary || ''}`,
    `Evidence:\n${evidenceText}`,
    'Do not invent evidence.'
  ].join('\n');

  try {
    const rawText = await callAi(prompt);
    const validation = validateRecommendation(rawText);
    if (!validation.valid) return { error: `Recommendation validation failed: ${validation.errors.join('; ')}` };
    await updateWorkflowState(issueId, { recommendation: validation.data });
    try {
      await appendActivity(issueId, 'approach_recommended', null, { recommendation: validation.data.recommendation });
    } catch (_) {}
    return { recommendation: validation.data };
  } catch (error) {
    return { error: error.message || 'Recommendation generation failed' };
  }
}
