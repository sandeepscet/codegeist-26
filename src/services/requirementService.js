import { kvs } from '@forge/kvs';
import { callAi } from './aiService.js';
import { validateRequirement } from './aiValidator.js';
import { workflowStateKey, forgeTimestamp, omitNullDeclaredFields } from './storageService.js';
import { appendActivity } from './activityService.js';

function requirementVersionKey(issueId, versionId) {
  return `rv:${issueId}:${versionId}`;
}

/**
 * Builds the LLM prompt for requirement extraction.
 *
 * @param {object} issueSnapshot - { summary, description }
 * @param {string} customerNotes
 * @returns {string}
 */
function buildRequirementPrompt(issueSnapshot, customerNotes) {
  const summary = issueSnapshot?.summary || '';
  const description = issueSnapshot?.description || '';
  const notes = customerNotes || '';

  return [
    'Extract a structured software requirement from the following Jira issue.',
    'Return ONLY valid JSON matching this schema (no markdown, no explanation):',
    '{',
    '  "summary": "<one-line summary>",',
    '  "goals": ["<goal>"],',
    '  "userStories": [{"asA": "<role>", "iWant": "<action>", "soThat": "<outcome>"}],',
    '  "acceptanceCriteria": ["<criterion>"],',
    '  "assumptions": ["<assumption>"],',
    '  "constraints": ["<constraint>"]',
    '}',
    '',
    `Issue summary: ${summary}`,
    `Issue description: ${description}`,
    customerNotes ? `Customer notes: ${notes}` : ''
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

/**
 * Extracts a requirement from a Jira issue using the LLM, validates it, and
 * persists an immutable Requirement_Version record.
 *
 * @param {string} issueId
 * @param {object} issueSnapshot
 * @param {string} customerNotes
 * @param {string} createdBy
 * @returns {Promise<{ versionId: string } | { error: string }>}
 */
export async function extractRequirement(issueId, issueSnapshot, customerNotes, createdBy) {
  const promptText = buildRequirementPrompt(issueSnapshot, customerNotes);
  const rawText = await callAi(promptText);

  const validation = validateRequirement(rawText);
  if (!validation.valid) {
    return { error: `Validation failed: ${validation.errors.join('; ')}` };
  }

  const versionId = crypto.randomUUID();
  const key = requirementVersionKey(issueId, versionId);
  const record = omitNullDeclaredFields({
    issueId,
    versionId,
    createdAt: forgeTimestamp(),
    createdBy: createdBy || null,
    content: validation.data,
    customerNotes: customerNotes || '',
    issueSnapshot: issueSnapshot || null
  });

  await kvs.entity('requirement-version').set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' });

  // Update workflow-state pointer
  const wsKey = workflowStateKey(issueId);
  const existingState = (await kvs.entity('workflow-state').get(wsKey)) || {};
  const isFirstRequirement = !existingState.currentRequirementVersionId;
  const updatedState = omitNullDeclaredFields({
    ...existingState,
    issueId,
    currentRequirementVersionId: versionId
  });
  delete updatedState.updatedAt;
  await kvs.entity('workflow-state').set(wsKey, updatedState, { keyPolicy: 'OVERRIDE' });

  // Fire-and-forget activity records
  try {
    if (isFirstRequirement) {
      await appendActivity(issueId, 'workflow_started', createdBy || null, { versionId });
    }
    await appendActivity(issueId, 'requirement_extracted', createdBy || null, { versionId });
  } catch (_) {
    // non-fatal
  }

  return { versionId };
}

/**
 * Persists customer notes on the Workflow_State for the given issue.
 *
 * @param {string} issueId
 * @param {string} customerNotes
 * @returns {Promise<{ ok: true }>}
 */
export async function saveCustomerNotes(issueId, customerNotes) {
  const wsKey = workflowStateKey(issueId);
  const existingState = (await kvs.entity('workflow-state').get(wsKey)) || {};
  const updatedState = omitNullDeclaredFields({
    ...existingState,
    issueId,
    customerNotes
  });
  delete updatedState.updatedAt;
  await kvs.entity('workflow-state').set(wsKey, updatedState, { keyPolicy: 'OVERRIDE' });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'customer_notes_saved', null, { customerNotes });
  } catch (_) {
    // non-fatal
  }

  return { ok: true };
}

/**
 * Retrieves a Requirement_Version record by issue and version identifiers.
 *
 * @param {string} issueId
 * @param {string} versionId
 * @returns {Promise<object|null>}
 */
export async function getRequirementVersion(issueId, versionId) {
  return kvs.entity('requirement-version').get(requirementVersionKey(issueId, versionId));
}
