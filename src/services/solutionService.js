import { kvs } from '@forge/kvs';
import { callAi } from './aiService.js';
import { validateSolution, validatePrototype } from './aiValidator.js';
import { solutionVersionKey, updateWorkflowState, forgeTimestamp, omitNullDeclaredFields } from './storageService.js';
import { appendActivity } from './activityService.js';

// ---------------------------------------------------------------------------
// Prompt builders
// ---------------------------------------------------------------------------

function buildSolutionPrompt(requirementContent, contextEvidence) {
  const req = requirementContent || {};
  const evidenceSummary =
    Array.isArray(contextEvidence) && contextEvidence.length > 0
      ? contextEvidence.map((e) => `- ${e.summary || e.title || JSON.stringify(e)}`).join('\n')
      : 'None provided.';

  return [
    'Generate a solution for the following software requirement.',
    'Return ONLY valid JSON matching this schema (no markdown, no explanation):',
    '{',
    '  "description": "<concise solution description>",',
    '  "approach": "<detailed technical approach>",',
    '  "keyFeatures": ["<feature>"],',
    '  "technicalConsiderations": ["<consideration>"],',
    '  "recommendation": "<reuse|configure|extend|new>"',
    '}',
    '',
    `Requirement summary: ${req.summary || ''}`,
    `Goals: ${(req.goals || []).join(', ')}`,
    `Acceptance criteria: ${(req.acceptanceCriteria || []).join('; ')}`,
    '',
    'Context evidence:',
    evidenceSummary
  ].join('\n');
}

function buildPrototypePrompt(solutionRecord, requirementContent) {
  const allowedTypes = [
    'text', 'heading', 'stack', 'box', 'inline', 'button', 'select',
    'radioGroup', 'checkboxGroup', 'textField', 'textArea', 'image',
    'lozenge', 'tag', 'sectionMessage', 'table', 'chart'
  ].join(', ');

  return [
    'Generate a UI prototype schema for the following solution.',
    'Return ONLY valid JSON as a single node tree (no markdown, no explanation).',
    'Each node must have: "type" (from allowed list), "props" (object), "children" (array of nodes).',
    `Allowed types: ${allowedTypes}`,
    'Rules: image nodes must have props.url starting with "https://". No html/code/script/dangerouslySetInnerHTML props.',
    '',
    `Solution description: ${solutionRecord?.description || ''}`,
    `Approach: ${solutionRecord?.approach || ''}`,
    `Requirement summary: ${requirementContent?.summary || ''}`
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/**
 * Generates a solution from the LLM, validates it, and stores an immutable
 * Solution_Version record. Updates the currentSolutionVersionId pointer.
 *
 * @param {string} issueId
 * @param {string} requirementVersionId
 * @param {Array}  contextEvidence
 * @param {string} createdBy
 * @returns {Promise<{ versionId: string } | { error: string }>}
 */
export async function generateSolution(issueId, requirementVersionId, contextEvidence, createdBy) {
  // Fetch the current requirement content to build the prompt
  let requirementContent = null;
  try {
    const rvKey = `rv:${issueId}:${requirementVersionId}`;
    const rvRecord = await kvs.entity('requirement-version').get(rvKey);
    requirementContent = rvRecord?.content || null;
  } catch (_) {
    // non-fatal; prompt degrades gracefully
  }

  const promptText = buildSolutionPrompt(requirementContent, contextEvidence);
  const rawText = await callAi(promptText);

  const validation = validateSolution(rawText);
  if (!validation.valid) {
    return { error: `Validation failed: ${validation.errors.join('; ')}` };
  }

  const versionId = crypto.randomUUID();
  const key = solutionVersionKey(issueId, versionId);
  const record = omitNullDeclaredFields({
    issueId,
    versionId,
    createdAt: forgeTimestamp(),
    createdBy: createdBy || null,
    requirementVersionId: requirementVersionId || null,
    description: validation.data.description,
    prototypeSchema: null,
    contextEvidence: contextEvidence || [],
    recommendation: validation.data.recommendation || null
  });

  await kvs.entity('solution-version').set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' });
  await updateWorkflowState(issueId, { currentSolutionVersionId: versionId });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'solution_generated', createdBy || null, { versionId });
  } catch (_) {
    // non-fatal
  }

  return { versionId };
}

/**
 * Generates a prototype schema for an existing solution, validates and security-gates
 * it, then creates a new immutable Solution_Version with the prototypeSchema set.
 *
 * Since solution-version records are immutable, we write a new version carrying
 * the prototype and move the currentSolutionVersionId pointer.
 *
 * @param {string} issueId
 * @param {string} solutionVersionId
 * @param {string} requirementVersionId
 * @param {string} createdBy
 * @returns {Promise<{ prototypeSchema: object } | { error: string }>}
 */
export async function generatePrototype(issueId, solutionVersionId, requirementVersionId, createdBy) {
  // Load the base solution record
  let solutionRecord = null;
  try {
    const svKey = solutionVersionKey(issueId, solutionVersionId);
    solutionRecord = await kvs.entity('solution-version').get(svKey);
  } catch (_) {
    // non-fatal
  }

  // Load requirement content for the prompt
  let requirementContent = null;
  try {
    const rvKey = `rv:${issueId}:${requirementVersionId}`;
    const rvRecord = await kvs.entity('requirement-version').get(rvKey);
    requirementContent = rvRecord?.content || null;
  } catch (_) {
    // non-fatal
  }

  const promptText = buildPrototypePrompt(solutionRecord, requirementContent);
  const rawText = await callAi(promptText);

  const validation = validatePrototype(rawText);
  if (!validation.valid) {
    return { error: `Validation failed: ${validation.errors.join('; ')}` };
  }

  // Create a new immutable solution-version record carrying the prototype
  const newVersionId = crypto.randomUUID();
  const newKey = solutionVersionKey(issueId, newVersionId);
  const newRecord = omitNullDeclaredFields({
    issueId,
    versionId: newVersionId,
    createdAt: forgeTimestamp(),
    createdBy: createdBy || null,
    requirementVersionId: requirementVersionId || solutionRecord?.requirementVersionId || null,
    description: solutionRecord?.description || '',
    prototypeSchema: validation.data,
    contextEvidence: solutionRecord?.contextEvidence || [],
    recommendation: solutionRecord?.recommendation || null
  });

  await kvs.entity('solution-version').set(newKey, newRecord, { keyPolicy: 'FAIL_IF_EXISTS' });
  await updateWorkflowState(issueId, { currentSolutionVersionId: newVersionId });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'prototype_generated', createdBy || null, { versionId: newVersionId });
  } catch (_) {
    // non-fatal
  }

  return { prototypeSchema: validation.data };
}

/**
 * Persists arbitrary solution data as a new immutable Solution_Version record
 * and updates the currentSolutionVersionId pointer.
 *
 * @param {string} issueId
 * @param {object} solutionData
 * @param {string} createdBy
 * @returns {Promise<{ versionId: string }>}
 */
export async function saveSolutionVersion(issueId, solutionData, createdBy) {
  const versionId = crypto.randomUUID();
  const key = solutionVersionKey(issueId, versionId);
  const record = {
    issueId,
    versionId,
    createdAt: forgeTimestamp(),
    createdBy: createdBy || null,
    requirementVersionId: solutionData?.requirementVersionId || null,
    description: solutionData?.description || '',
    prototypeSchema: solutionData?.prototypeSchema || null,
    contextEvidence: solutionData?.contextEvidence || [],
    recommendation: solutionData?.recommendation || null
  };

  await kvs.entity('solution-version').set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' });
  await updateWorkflowState(issueId, { currentSolutionVersionId: versionId });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'solution_version_saved', createdBy || null, { versionId });
  } catch (_) {
    // non-fatal
  }

  return { versionId };
}

/**
 * Retrieves a Solution_Version record by issue and version identifiers.
 *
 * @param {string} issueId
 * @param {string} versionId
 * @returns {Promise<object|null>}
 */
export async function getSolutionVersion(issueId, versionId) {
  return kvs.entity('solution-version').get(solutionVersionKey(issueId, versionId));
}
