import { kvs } from '@forge/kvs';
import { approvalKey, getWorkflowState, updateWorkflowState, forgeTimestamp, omitNullDeclaredFields } from './storageService.js';
import { appendActivity } from './activityService.js';

// ---------------------------------------------------------------------------
// Validity predicate — pure, no I/O
// ---------------------------------------------------------------------------

/**
 * Returns true when the approval is valid for the current workflow-state
 * pointers. An approval is valid iff its recorded requirementVersionId and
 * solutionVersionId both equal the current pointers on the workflow-state.
 *
 * Validity is computed, not stored, so no approval record is ever mutated.
 * When a new requirement or solution version is saved (the pointer moves),
 * older approvals automatically fail this check (drift invalidation).
 *
 * @param {{ requirementVersionId: string, solutionVersionId: string }} approval
 * @param {{ currentRequirementVersionId: string, currentSolutionVersionId: string }} workflowState
 * @returns {boolean}
 */
export function isApprovalValid(approval, workflowState) {
  if (!approval || !workflowState) return false;
  return (
    approval.requirementVersionId === workflowState.currentRequirementVersionId &&
    approval.solutionVersionId === workflowState.currentSolutionVersionId
  );
}

// ---------------------------------------------------------------------------
// recordApproval — write an immutable approval and update the workflow pointer
// ---------------------------------------------------------------------------

/**
 * Records an approval or change-request bound to the exact current
 * requirement and solution versions. Writes an immutable `approval` record
 * using `keyPolicy: 'FAIL_IF_EXISTS'` and updates `workflow-state.currentApprovalId`.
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
export async function recordApproval(issueId, payload) {
  if (!issueId) return { error: 'issueId is required' };

  const { reviewerId, reviewerName, decision, feedback } = payload || {};

  if (!reviewerId) return { error: 'reviewerId is required' };
  if (decision !== 'approved' && decision !== 'change_requested') {
    return { error: 'decision must be "approved" or "change_requested"' };
  }

  // Read current workflow state to capture the exact version pointers
  const state = await getWorkflowState(issueId);
  if (!state) return { error: 'No workflow state found for this issue' };

  const { currentRequirementVersionId, currentSolutionVersionId } = state;
  if (!currentRequirementVersionId) {
    return { error: 'No current requirement version. Extract a requirement first.' };
  }
  if (!currentSolutionVersionId) {
    return { error: 'No current solution version. Generate a solution first.' };
  }

  const approvalId = crypto.randomUUID();
  const key = approvalKey(issueId, approvalId);
  const record = omitNullDeclaredFields({
    issueId,
    approvalId,
    createdAt: forgeTimestamp(),
    reviewerId,
    reviewerName: reviewerName || null,
    decision,
    feedback: feedback || '',
    requirementVersionId: currentRequirementVersionId,
    solutionVersionId: currentSolutionVersionId
  });

  await kvs.entity('approval').set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' });
  await updateWorkflowState(issueId, { currentApprovalId: approvalId });

  // Fire-and-forget activity record
  try {
    await appendActivity(issueId, 'approval_recorded', reviewerId, {
      approvalId,
      decision,
      requirementVersionId: currentRequirementVersionId,
      solutionVersionId: currentSolutionVersionId
    });
  } catch (_) {
    // non-fatal
  }

  return { approvalId };
}

/**
 * Retrieves an approval record by issue and approvalId.
 *
 * @param {string} issueId
 * @param {string} approvalId
 * @returns {Promise<object|null>}
 */
export async function getApproval(issueId, approvalId) {
  return kvs.entity('approval').get(approvalKey(issueId, approvalId));
}
