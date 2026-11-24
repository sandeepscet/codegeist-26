import ResolverModule from '@forge/resolver';
import { getJiraIssueContext } from '../services/jiraContextService.js';
import { getWorkflowState, saveWorkflowState } from '../services/storageService.js';
import { createWorkflowState } from '../models/dataModels.js';
import * as requirementService from '../services/requirementService.js';
import * as solutionService from '../services/solutionService.js';
import * as validationService from '../services/validationService.js';
import * as mockupService from '../services/mockupService.js';
import * as developmentReadyService from '../services/developmentReadyService.js';
import * as jiraTransitionService from '../services/jiraTransitionService.js';
import { appendActivity } from '../services/activityService.js';
import * as productContextService from '../services/productContextService.js';

const Resolver = [ResolverModule, ResolverModule?.default, ResolverModule?.default?.default]
  .find((candidate) => typeof candidate === 'function');

if (!Resolver) {
  throw new TypeError('@forge/resolver did not export a Resolver constructor');
}

const resolver = new Resolver();

// ---------------------------------------------------------------------------
// Milestone transition constants (Logical_Mapping, Req 10.1–10.5)
// ---------------------------------------------------------------------------

const STATUS_IN_PROGRESS          = 'IN PROGRESS';
const STATUS_IN_REVIEW            = 'IN REVIEW';
const STATUS_READY_FOR_DEVELOPMENT = 'READY FOR DEVELOPMENT';

/**
 * Fires a Jira status transition non-fatally. Transition failures must NOT
 * block the primary operation (Req 10.3, 10.4).
 *
 * @param {string|undefined} issueKey
 * @param {string} targetStatusName
 * @returns {Promise<{ transitionWarning?: string }>}
 */
async function fireTransition(issueKey, targetStatusName) {
  if (!issueKey) return {};
  try {
    const result = await jiraTransitionService.transitionToStatus(issueKey, targetStatusName);
    if (result.error) {
      return { transitionWarning: result.error };
    }
    // Fire-and-forget activity for the transition
    try {
      await appendActivity(issueKey, 'transitioned_to_status', null, { targetStatusName });
    } catch (_) {
      // non-fatal
    }
    return {};
  } catch (err) {
    return { transitionWarning: err.message || 'Transition failed' };
  }
}

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

function deriveNextAction(state) {
  if (!state?.currentRequirementVersionId) return 'Extract and save a requirement';
  if (!state?.currentSolutionVersionId) return 'Generate and save a solution';
  if (!state?.currentApprovalId) return 'Approve the requirement and solution';
  if (!state?.currentMockupVersionId) return 'Generate the mockup';
  if (!state?.currentMockupApprovalId) return 'Approve the mockup';
  return 'Complete the development handoff';
}

// ---------------------------------------------------------------------------
// Resolvers
// ---------------------------------------------------------------------------

resolver.define('getText', () => 'Hello, world!');

resolver.define('getIssueContext', async (request) => {
  try {
    const platformContext = request.payload?.platformContext || request.context;
    return getJiraIssueContext(platformContext);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('getWorkflowState', async (request) => {
  try {
    const issueId = request.payload?.issueId;
    if (!issueId) return { error: 'issueId is required' };

    let state = await getWorkflowState(issueId);
    if (!state) {
      state = await saveWorkflowState(issueId, createWorkflowState(issueId));
    }

    return { ...state, nextAction: deriveNextAction(state) };
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('extractRequirement', async (request) => {
  try {
    const { issueId, issueKey, issueSnapshot, customerNotes, createdBy } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };

    // Capture whether this is the first requirement before the call
    const stateBefore = await getWorkflowState(issueId);
    const isFirstRequirement = !stateBefore?.currentRequirementVersionId;

    const result = await requirementService.extractRequirement(issueId, issueSnapshot, customerNotes, createdBy);
    if (result.error) return result;

    // Milestone: transition to IN PROGRESS on first requirement extraction (Req 10.1)
    let transitionWarning;
    if (isFirstRequirement) {
      const tw = await fireTransition(issueKey, STATUS_IN_PROGRESS);
      transitionWarning = tw.transitionWarning;
    }

    return transitionWarning ? { ...result, transitionWarning } : result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('saveCustomerNotes', async (request) => {
  try {
    const { issueId, customerNotes } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };
    return requirementService.saveCustomerNotes(issueId, customerNotes);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('generateSolution', async (request) => {
  try {
    const { issueId, issueKey, requirementVersionId, contextEvidence } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };

    const createdBy = request.context?.accountId || request.context?.principal?.accountId;
    const result = await solutionService.generateSolution(issueId, requirementVersionId, contextEvidence, createdBy);
    if (result.error) return result;

    // Milestone: transition to IN REVIEW when solution is first set (Req 10.2)
    const { transitionWarning } = await fireTransition(issueKey, STATUS_IN_REVIEW);

    return transitionWarning ? { ...result, transitionWarning } : result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('generatePrototype', async (request) => {
  try {
    const { issueId, solutionVersionId, requirementVersionId } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };
    const createdBy = request.context?.accountId || request.context?.principal?.accountId;
    return solutionService.generatePrototype(issueId, solutionVersionId, requirementVersionId, createdBy);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('saveSolutionVersion', async (request) => {
  try {
    const { issueId, issueKey, solutionData, createdBy } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };

    const result = await solutionService.saveSolutionVersion(issueId, solutionData, createdBy);
    if (result.error) return result;

    // Milestone: transition to IN REVIEW (awaiting validation) (Req 10.2)
    const { transitionWarning } = await fireTransition(issueKey, STATUS_IN_REVIEW);

    return transitionWarning ? { ...result, transitionWarning } : result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('recordApproval', async (request) => {
  try {
    const { issueId, reviewerId, reviewerName, decision, feedback } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };
    return validationService.recordApproval(issueId, {
      reviewerId,
      reviewerName,
      decision,
      feedback
    });
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('generateMockup', async (request) => {
  try {
    const { issueId, issueKey } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };

    const createdBy = request.context?.accountId || request.context?.principal?.accountId;
    const result = await mockupService.generateMockup(issueId, createdBy);
    if (result.error) return result;

    // Milestone: transition to IN REVIEW (awaiting mockup approval) (Req 10.2)
    const { transitionWarning } = await fireTransition(issueKey, STATUS_IN_REVIEW);

    return transitionWarning ? { ...result, transitionWarning } : result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('saveMockupVersion', async (request) => {
  try {
    const { issueId, issueKey, mockupData } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };

    const createdBy = request.context?.accountId || request.context?.principal?.accountId;
    const result = await mockupService.saveMockupVersion(issueId, mockupData, createdBy);
    if (result.error) return result;

    // Milestone: transition to IN REVIEW (mockup saved, awaiting approval) (Req 10.2)
    const { transitionWarning } = await fireTransition(issueKey, STATUS_IN_REVIEW);

    return transitionWarning ? { ...result, transitionWarning } : result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('recordMockupApproval', async (request) => {
  try {
    const { issueId, decision, feedback } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };
    const reviewerId = request.context?.accountId || request.context?.principal?.accountId;
    return mockupService.recordMockupApproval(issueId, {
      reviewerId,
      decision,
      feedback
    });
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('completeMockupStep', async (request) => {
  try {
    const { issueId, mockupUrl, noMockupRequired } = request.payload || {};
    const reviewerId = request.context?.accountId || request.context?.principal?.accountId;
    return mockupService.completeMockupStep(issueId, { mockupUrl, noMockupRequired }, reviewerId);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('checkReadiness', async (request) => {
  try {
    const { issueId } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };

    const result = await developmentReadyService.checkReadiness(issueId);

    // Fire-and-forget activity when ready (Req 12.3)
    if (result.ready) {
      try {
        await appendActivity(issueId, 'readiness_checked', null, {});
      } catch (_) {
        // non-fatal
      }
    }

    return result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('generateHandoff', async (request) => {
  try {
    const { issueId, createdBy } = request.payload || {};
    if (!issueId) return { error: 'issueId is required' };
    return developmentReadyService.generateHandoff(issueId, createdBy);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('postHandoffToJira', async (request) => {
  try {
    const { issueId, issueKey, handoff, actorId } = request.payload || {};
    if (!issueId || !issueKey) return { error: 'issueId and issueKey are required' };

    const result = await developmentReadyService.postHandoffToJira(issueId, issueKey, handoff, actorId);
    if (result.error) return result;

    // Milestone: transition to READY FOR DEVELOPMENT after handoff is posted (Req 10.1)
    const { transitionWarning } = await fireTransition(issueKey, STATUS_READY_FOR_DEVELOPMENT);

    return transitionWarning ? { ...result, transitionWarning } : result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('updateHandoffDescription', async (request) => {
  try {
    const { issueId, issueKey, handoff } = request.payload || {};
    if (!issueId || !issueKey) return { error: 'issueId and issueKey are required' };

    return developmentReadyService.updateIssueDescription(
      issueId,
      issueKey,
      handoff,
      request.context?.accountId || request.context?.principal?.accountId
    );
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('transitionToStatus', async (request) => {
  try {
    const { issueKey, targetStatusName } = request.payload || {};
    if (!issueKey || !targetStatusName) return { error: 'issueKey and targetStatusName are required' };

    const result = await jiraTransitionService.transitionToStatus(issueKey, targetStatusName);
    if (!result.error) {
      // Fire-and-forget activity for explicit transitions
      try {
        await appendActivity(issueKey, 'transitioned_to_status', null, { targetStatusName });
      } catch (_) {
        // non-fatal
      }
    }
    return result;
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('searchProductContext', async (request) => {
  try {
    const { issueId, jql, issueKey } = request.payload || {};
    return productContextService.searchProductContext(issueId, jql, issueKey);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('searchConfluenceEvidence', async (request) => {
  try {
    const { cql } = request.payload || {};
    return productContextService.searchConfluenceEvidence(cql);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('saveEvidence', async (request) => {
  try {
    const { issueId, evidence } = request.payload || {};
    return productContextService.saveEvidence(issueId, evidence);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

resolver.define('recommendApproach', async (request) => {
  try {
    const { issueId, requirementContent, evidence } = request.payload || {};
    return productContextService.recommendApproach(issueId, requirementContent, evidence);
  } catch (err) {
    return { error: err.message || 'Internal error' };
  }
});

export const handler = resolver.getDefinitions();
