import { kvs } from '@forge/kvs';
import { callAi } from './aiService.js';
import { validateMockup } from './aiValidator.js';
import { mockupVersionKey, mockupApprovalKey, getWorkflowState, updateWorkflowState, forgeTimestamp, omitNullDeclaredFields } from './storageService.js';
import { isApprovalValid } from './validationService.js';
import { appendActivity } from './activityService.js';

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

function buildMockupPrompt(requirementContent, solutionRecord, approvalFeedback) {
  const allowedTypes = [
    'text', 'heading', 'stack', 'box', 'inline', 'button', 'select',
    'radioGroup', 'checkboxGroup', 'textField', 'textArea', 'image',
    'lozenge', 'tag', 'sectionMessage', 'table', 'chart'
  ].join(', ');

  const req = requirementContent || {};
  const sol = solutionRecord || {};

  return [
    'Generate a refined UI mockup schema for the following approved requirement and solution.',
    'Return ONLY valid JSON as a single node tree (no markdown, no explanation).',
    'Each node must have: "type" (from allowed list), "props" (object), "children" (array of nodes).',
    `Allowed types: ${allowedTypes}`,
    'Rules: image nodes must have props.url starting with "https://". No html/code/script/dangerouslySetInnerHTML props.',
    '',
    `Requirement summary: ${req.summary || ''}`,
    `Goals: ${(req.goals || []).join(', ')}`,
    `Acceptance criteria: ${(req.acceptanceCriteria || []).join('; ')}`,
    '',
    `Solution description: ${sol.description || ''}`,
    `Approach: ${sol.approach || ''}`,
    '',
    `Reviewer feedback: ${approvalFeedback || 'None'}`
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Validity predicate — pure, no I/O
// ---------------------------------------------------------------------------

/**
 * Returns true when the mockup approval is valid for the current workflow-state
 * pointer. Validity is computed (not stored): a mockup approval is valid iff
 * its recorded mockupVersionId equals the current pointer on the workflow-state.
 *
 * When a newer Mockup_Version is saved the pointer moves, so older approvals
 * automatically fail this check (mockup drift invalidation, Req 8.13, 8.14).
 *
 * @param {{ mockupVersionId: string }} mockupApproval
 * @param {{ currentMockupVersionId: string }} workflowState
 * @returns {boolean}
 */
export function isMockupApprovalValid(mockupApproval, workflowState) {
  if (!mockupApproval || !workflowState) return false;
  return mockupApproval.mockupVersionId === workflowState.currentMockupVersionId;
}

// ---------------------------------------------------------------------------
// generateMockup
// ---------------------------------------------------------------------------

/**
 * Generates a refined UI mockup from the LLM, validates it against the
 * mockup schema (same constrained node tree + security gate as the prototype
 * schema), and stores an immutable Mockup_Version record linked to the current
 * requirement and solution versions.
 *
 * GATED: requires an approval valid for the current req+solution versions.
 *
 * @param {string} issueId
 * @param {string} createdBy
 * @returns {Promise<{ mockupVersionId: string } | { error: string }>}
 */
export async function generateMockup(issueId, createdBy) {
  if (!issueId) return { error: 'issueId is required' };

  // Read current workflow state to get version pointers
  const state = await getWorkflowState(issueId);
  if (!state) return { error: 'No workflow state found for this issue' };

  const { currentRequirementVersionId, currentSolutionVersionId, currentApprovalId } = state;

  if (!currentRequirementVersionId) {
    return { error: 'No current requirement version. Extract a requirement first.' };
  }
  if (!currentSolutionVersionId) {
    return { error: 'No current solution version. Generate a solution first.' };
  }
  if (!currentApprovalId) {
    return { error: 'No current approval. The requirement and solution must be approved first.' };
  }

  // Gate: verify the current approval is valid for the current req+solution versions
  let approvalRecord = null;
  try {
    const apKey = `ap:${issueId}:${currentApprovalId}`;
    approvalRecord = await kvs.entity('approval').get(apKey);
  } catch (_) {
    // non-fatal; fall through to the check below
  }

  if (!approvalRecord || !isApprovalValid(approvalRecord, state)) {
    return {
      error: 'The current approval is not valid for the current requirement and solution versions. Record a new approval first.'
    };
  }

  // Load requirement content for the prompt
  let requirementContent = null;
  try {
    const rvKey = `rv:${issueId}:${currentRequirementVersionId}`;
    const rvRecord = await kvs.entity('requirement-version').get(rvKey);
    requirementContent = rvRecord?.content || null;
  } catch (_) {
    // non-fatal; prompt degrades gracefully
  }

  // Load solution record for the prompt
  let solutionRecord = null;
  try {
    const svKey = `sv:${issueId}:${currentSolutionVersionId}`;
    solutionRecord = await kvs.entity('solution-version').get(svKey);
  } catch (_) {
    // non-fatal
  }

  const promptText = buildMockupPrompt(
    requirementContent,
    solutionRecord,
    approvalRecord?.feedback || ''
  );

  const rawText = await callAi(promptText);

  // Validate through AiValidator (mockup schema = prototype schema, Req 8.4, 8.6)
  const validation = validateMockup(rawText);
  if (!validation.valid) {
    return { error: `Mockup validation failed: ${validation.errors.join('; ')}` };
  }

  // Create immutable Mockup_Version record (FAIL_IF_EXISTS, Req 8.7, 8.8, 8.9)
  const versionId = crypto.randomUUID();
  const key = mockupVersionKey(issueId, versionId);
  const record = omitNullDeclaredFields({
    issueId,
    versionId,
    createdAt: forgeTimestamp(),
    createdBy: createdBy || null,
    requirementVersionId: currentRequirementVersionId,
    solutionVersionId: currentSolutionVersionId,
    mockupSchema: validation.data,
    notes: ''
  });

  await kvs.entity('mockup-version').set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' });

  // Update the currentMockupVersionId pointer on workflow-state
  await updateWorkflowState(issueId, { currentMockupVersionId: versionId });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'mockup_generated', createdBy || null, { versionId });
  } catch (_) {
    // non-fatal
  }

  return { mockupVersionId: versionId, mockupSchema: validation.data };
}

/**
 * Completes the design review step with an external design link or an explicit
 * decision that a Figma mockup is not required.
 */
export async function completeMockupStep(issueId, { mockupUrl, noMockupRequired } = {}, reviewerId) {
  if (!issueId) return { error: 'issueId is required' };
  if (!reviewerId) return { error: 'Unable to identify the current Jira user' };
  if (noMockupRequired !== true && !mockupUrl) {
    return { error: 'Enter an HTTPS mockup link or choose No Figma required' };
  }
  if (noMockupRequired === true && mockupUrl) {
    return { error: 'Choose either a mockup link or No Figma required' };
  }

  if (mockupUrl) {
    try {
      if (new URL(mockupUrl).protocol !== 'https:') {
        return { error: 'Mockup link must use HTTPS' };
      }
    } catch (_) {
      return { error: 'Enter a valid HTTPS mockup link' };
    }
  }

  const state = await getWorkflowState(issueId);
  if (!state?.currentRequirementVersionId) {
    return { error: 'No current requirement version. Extract a requirement first.' };
  }
  if (!state.currentSolutionVersionId) {
    return { error: 'No current solution version. Generate a solution first.' };
  }
  if (!state.currentApprovalId) {
    return { error: 'Approve the requirement and solution before completing the mockup step.' };
  }

  const approval = await kvs.entity('approval').get(`ap:${issueId}:${state.currentApprovalId}`);
  if (!approval || !isApprovalValid(approval, state)) {
    return { error: 'The current requirement and solution approval is no longer valid.' };
  }

  const notes = noMockupRequired ? 'No Figma mockup required' : `External mockup: ${mockupUrl}`;
  const version = await saveMockupVersion(issueId, {
    requirementVersionId: state.currentRequirementVersionId,
    solutionVersionId: state.currentSolutionVersionId,
    notes
  }, reviewerId);
  if (version.error) return version;

  const approvalResult = await recordMockupApproval(issueId, {
    reviewerId,
    decision: 'approved',
    feedback: notes
  });
  if (approvalResult.error) return approvalResult;

  const completedSteps = Array.isArray(state.completedSteps) ? state.completedSteps : [];
  const nextCompletedSteps = noMockupRequired
    ? [...new Set([...completedSteps, 'mockup-not-required'])]
    : completedSteps.filter((step) => step !== 'mockup-not-required');
  await updateWorkflowState(issueId, { completedSteps: nextCompletedSteps });

  return {
    mockupVersionId: version.versionId,
    approvalId: approvalResult.approvalId,
    mockupUrl: mockupUrl || null,
    noMockupRequired: noMockupRequired === true
  };
}

// ---------------------------------------------------------------------------
// saveMockupVersion
// ---------------------------------------------------------------------------

/**
 * Persists arbitrary mockup data as a new immutable Mockup_Version record
 * and updates the currentMockupVersionId pointer. Used when a user manually
 * edits the mockup (Req 8.9).
 *
 * @param {string} issueId
 * @param {object} mockupData
 * @param {string} createdBy
 * @returns {Promise<{ versionId: string }>}
 */
export async function saveMockupVersion(issueId, mockupData, createdBy) {
  if (!issueId) return { error: 'issueId is required' };

  const versionId = crypto.randomUUID();
  const key = mockupVersionKey(issueId, versionId);
  const record = omitNullDeclaredFields({
    issueId,
    versionId,
    createdAt: forgeTimestamp(),
    createdBy: createdBy || null,
    requirementVersionId: mockupData?.requirementVersionId || null,
    solutionVersionId: mockupData?.solutionVersionId || null,
    mockupSchema: mockupData?.mockupSchema || null,
    notes: mockupData?.notes || ''
  });

  await kvs.entity('mockup-version').set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' });
  await updateWorkflowState(issueId, { currentMockupVersionId: versionId });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'mockup_version_saved', createdBy || null, { versionId });
  } catch (_) {
    // non-fatal
  }

  return { versionId };
}

// ---------------------------------------------------------------------------
// recordMockupApproval
// ---------------------------------------------------------------------------

/**
 * Records a mockup approval or change-request bound to the exact current
 * Mockup_Version identifier. Writes an immutable `mockup-approval` record
 * using `keyPolicy: 'FAIL_IF_EXISTS'` and updates
 * `workflow-state.currentMockupApprovalId`.
 *
 * @param {string} issueId
 * @param {{
 *   reviewerId: string,
 *   reviewerName?: string,
 *   decision: 'approved' | 'change_requested',
 *   feedback?: string
 * }} payload
 * @returns {Promise<{ approvalId: string } | { error: string }>}
 */
export async function recordMockupApproval(issueId, payload) {
  if (!issueId) return { error: 'issueId is required' };

  const { reviewerId, reviewerName, decision, feedback } = payload || {};

  if (!reviewerId) return { error: 'reviewerId is required' };
  if (decision !== 'approved' && decision !== 'change_requested') {
    return { error: 'decision must be "approved" or "change_requested"' };
  }

  // Read current workflow state to capture the exact mockup version pointer
  const state = await getWorkflowState(issueId);
  if (!state) return { error: 'No workflow state found for this issue' };

  const { currentMockupVersionId } = state;
  if (!currentMockupVersionId) {
    return { error: 'No current mockup version. Generate a mockup first.' };
  }

  const approvalId = crypto.randomUUID();
  const key = mockupApprovalKey(issueId, approvalId);
  const record = omitNullDeclaredFields({
    issueId,
    approvalId,
    createdAt: forgeTimestamp(),
    reviewerId,
    reviewerName: reviewerName || null,
    decision,
    feedback: feedback || '',
    mockupVersionId: currentMockupVersionId
  });

  await kvs.entity('mockup-approval').set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' });
  await updateWorkflowState(issueId, { currentMockupApprovalId: approvalId });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'mockup_approval_recorded', reviewerId, {
      approvalId,
      decision,
      mockupVersionId: currentMockupVersionId
    });
  } catch (_) {
    // non-fatal
  }

  return { approvalId };
}

// ---------------------------------------------------------------------------
// getMockupVersion
// ---------------------------------------------------------------------------

/**
 * Retrieves a Mockup_Version record by issue and version identifier.
 *
 * @param {string} issueId
 * @param {string} versionId
 * @returns {Promise<object|null>}
 */
export async function getMockupVersion(issueId, versionId) {
  return kvs.entity('mockup-version').get(mockupVersionKey(issueId, versionId));
}

// ---------------------------------------------------------------------------
// getMockupApproval
// ---------------------------------------------------------------------------

/**
 * Retrieves a Mockup_Approval record by issue and approvalId.
 *
 * @param {string} issueId
 * @param {string} approvalId
 * @returns {Promise<object|null>}
 */
export async function getMockupApproval(issueId, approvalId) {
  return kvs.entity('mockup-approval').get(mockupApprovalKey(issueId, approvalId));
}
