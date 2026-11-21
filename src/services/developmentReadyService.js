import { kvs } from '@forge/kvs';
import { asUser, route } from '@forge/api';
import { callAi } from './aiService.js';
import { validateHandoff } from './aiValidator.js';
import {
  getWorkflowState,
  approvalKey,
  mockupApprovalKey,
  requirementVersionKey,
  solutionVersionKey
} from './storageService.js';
import { isApprovalValid } from './validationService.js';
import { isMockupApprovalValid } from './mockupService.js';
import { appendActivity } from './activityService.js';

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

function buildHandoffPrompt(requirementContent, solutionRecord) {
  const req = requirementContent || {};
  const sol = solutionRecord || {};

  return [
    'Generate a development handoff document for the following approved requirement and solution.',
    'Return ONLY valid JSON matching this schema (no markdown, no explanation):',
    '{',
    '  "acceptanceCriteria": ["<criterion>"],',
    '  "implementationNotes": "<detailed notes>",',
    '  "openQuestions": ["<question>"],',
    '  "risks": ["<risk>"]',
    '}',
    '',
    `Requirement summary: ${req.summary || ''}`,
    `Goals: ${(req.goals || []).join(', ')}`,
    `Acceptance criteria: ${(req.acceptanceCriteria || []).join('; ')}`,
    `User stories: ${(req.userStories || []).map(u => `As a ${u.asA}, I want ${u.iWant}, so that ${u.soThat}`).join('; ')}`,
    '',
    `Solution description: ${sol.description || ''}`,
    `Approach: ${sol.approach || ''}`,
    `Key features: ${(sol.keyFeatures || []).join(', ')}`
  ].join('\n');
}

// ---------------------------------------------------------------------------
// checkReadiness — completeness predicate
// ---------------------------------------------------------------------------

/**
 * Checks whether all five prerequisites for development readiness are met.
 *
 * Completeness predicate (Req 9.1, 7.5, 8.14):
 *   1. currentRequirementVersionId exists
 *   2. currentSolutionVersionId exists
 *   3. currentApprovalId exists AND the approval is valid for the current req+sol versions
 *   4. currentMockupVersionId exists
 *   5. currentMockupApprovalId exists AND the mockup approval is valid for the current mockup version
 *
 * @param {string} issueId
 * @returns {Promise<{ ready: boolean, missing: string[] }>}
 */
export async function checkReadiness(issueId) {
  if (!issueId) return { ready: false, missing: ['issueId is required'] };

  const state = await getWorkflowState(issueId);
  if (!state) return { ready: false, missing: ['No workflow state found'] };

  const missing = [];

  const {
    currentRequirementVersionId,
    currentSolutionVersionId,
    currentApprovalId,
    currentMockupVersionId,
    currentMockupApprovalId
  } = state;

  if (!currentRequirementVersionId) {
    missing.push('No current requirement version');
  }

  if (!currentSolutionVersionId) {
    missing.push('No current solution version');
  }

  // Check approval validity
  if (!currentApprovalId) {
    missing.push('No current approval');
  } else {
    let approvalRecord = null;
    try {
      const apKey = approvalKey(issueId, currentApprovalId);
      approvalRecord = await kvs.entity('approval').get(apKey);
    } catch (_) {
      // non-fatal
    }
    if (!approvalRecord || !isApprovalValid(approvalRecord, state)) {
      missing.push('Approval not valid for current versions');
    }
  }

  if (!currentMockupVersionId) {
    missing.push('No current mockup version');
  }

  // Check mockup approval validity
  if (!currentMockupApprovalId) {
    missing.push('No current mockup approval');
  } else {
    let mockupApprovalRecord = null;
    try {
      const maKey = mockupApprovalKey(issueId, currentMockupApprovalId);
      mockupApprovalRecord = await kvs.entity('mockup-approval').get(maKey);
    } catch (_) {
      // non-fatal
    }
    if (!mockupApprovalRecord || !isMockupApprovalValid(mockupApprovalRecord, state)) {
      missing.push('Mockup approval not valid for current mockup version');
    }
  }

  const result = { ready: missing.length === 0, missing };

  return result;
}

// ---------------------------------------------------------------------------
// generateHandoff — LLM + validation + activity record
// ---------------------------------------------------------------------------

/**
 * Generates a development handoff document using the LLM, validates it
 * against the handoff schema, and stores an activity-history record on success.
 *
 * Flow (Req 9.2, 9.3, 9.4):
 *   1. Call checkReadiness — if not ready, return error
 *   2. Load current requirement and solution versions from kvs
 *   3. Build LLM prompt
 *   4. Call callAi(prompt)
 *   5. Validate with validateHandoff
 *   6. If validation fails → return { error } (no records stored)
 *   7. If valid → store an immutable activity-history record
 *   8. Return { handoff: validatedHandoffData }
 *
 * @param {string} issueId
 * @param {string} createdBy
 * @returns {Promise<{ handoff: object } | { error: string }>}
 */
export async function generateHandoff(issueId, createdBy) {
  if (!issueId) return { error: 'issueId is required' };

  const readiness = await checkReadiness(issueId);
  if (!readiness.ready) {
    return { error: `Not ready for handoff. Missing: ${readiness.missing.join(', ')}` };
  }

  const state = await getWorkflowState(issueId);
  const { currentRequirementVersionId, currentSolutionVersionId } = state;

  // Load requirement content
  let requirementContent = null;
  try {
    const rvKey = requirementVersionKey(issueId, currentRequirementVersionId);
    const rvRecord = await kvs.entity('requirement-version').get(rvKey);
    requirementContent = rvRecord?.content || null;
  } catch (_) {
    // non-fatal; prompt degrades gracefully
  }

  // Load solution record
  let solutionRecord = null;
  try {
    const svKey = solutionVersionKey(issueId, currentSolutionVersionId);
    solutionRecord = await kvs.entity('solution-version').get(svKey);
  } catch (_) {
    // non-fatal
  }

  const promptText = buildHandoffPrompt(requirementContent, solutionRecord);
  const rawText = await callAi(promptText);

  const validation = validateHandoff(rawText);
  if (!validation.valid) {
    return { error: `Handoff validation failed: ${validation.errors.join('; ')}` };
  }

  // Store activity record on success (Req 9.2)
  try {
    await appendActivity(issueId, 'handoff_generated', createdBy || null, {
      requirementVersionId: currentRequirementVersionId,
      solutionVersionId: currentSolutionVersionId
    });
  } catch (_) {
    // non-fatal; handoff generation still succeeds
  }

  return { handoff: validation.data };
}

// ---------------------------------------------------------------------------
// postHandoffToJira — write Jira comment with handoff (Req 9.5)
// ---------------------------------------------------------------------------

/**
 * Posts a Jira comment containing the handoff document in Atlassian Document
 * Format (ADF).
 *
 * @param {string} issueId
 * @param {string} issueKey
 * @param {object} handoff
 * @param {string} actorId
 * @returns {Promise<{ ok: true } | { error: string }>}
 */
export async function postHandoffToJira(issueId, issueKey, handoff, actorId) {
  if (!issueKey) return { error: 'issueKey is required' };
  if (!handoff) return { error: 'handoff is required' };

  // Build ADF body from handoff fields
  const adfContent = [];

  adfContent.push({
    type: 'heading',
    attrs: { level: 2 },
    content: [{ type: 'text', text: 'Development Handoff' }]
  });

  // Acceptance criteria
  if (handoff.acceptanceCriteria && handoff.acceptanceCriteria.length > 0) {
    adfContent.push({
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: 'Acceptance Criteria' }]
    });
    adfContent.push({
      type: 'bulletList',
      content: handoff.acceptanceCriteria.map((criterion) => ({
        type: 'listItem',
        content: [{
          type: 'paragraph',
          content: [{ type: 'text', text: criterion }]
        }]
      }))
    });
  }

  // Implementation notes
  if (handoff.implementationNotes) {
    adfContent.push({
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: 'Implementation Notes' }]
    });
    adfContent.push({
      type: 'paragraph',
      content: [{ type: 'text', text: handoff.implementationNotes }]
    });
  }

  // Open questions
  if (handoff.openQuestions && handoff.openQuestions.length > 0) {
    adfContent.push({
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: 'Open Questions' }]
    });
    adfContent.push({
      type: 'bulletList',
      content: handoff.openQuestions.map((q) => ({
        type: 'listItem',
        content: [{
          type: 'paragraph',
          content: [{ type: 'text', text: q }]
        }]
      }))
    });
  }

  // Risks
  if (handoff.risks && handoff.risks.length > 0) {
    adfContent.push({
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: 'Risks' }]
    });
    adfContent.push({
      type: 'bulletList',
      content: handoff.risks.map((risk) => ({
        type: 'listItem',
        content: [{
          type: 'paragraph',
          content: [{ type: 'text', text: risk }]
        }]
      }))
    });
  }

  const body = {
    body: {
      type: 'doc',
      version: 1,
      content: adfContent
    }
  };

  try {
    const response = await asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}/comment`,
      {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' }
      }
    );

    if (!response.ok) {
      return { error: `Failed to post Jira comment: HTTP ${response.status}` };
    }

    // Store activity record
    if (issueId) {
      try {
        await appendActivity(issueId, 'handoff_posted_to_jira', actorId || null, {
          issueKey
        });
      } catch (_) {
        // non-fatal
      }
    }

    return { ok: true };
  } catch (err) {
    return { error: `Failed to post Jira comment: ${err.message}` };
  }
}
