import { createRecord, activityHistoryKey, forgeTimestamp, omitNullDeclaredFields } from './storageService.js';

/**
 * Appends an immutable activity-history record for an issue.
 *
 * @param {string} issueId
 * @param {string} action    — e.g. 'requirement_extracted', 'solution_generated'
 * @param {string} actorId   — the user/account performing the action
 * @param {object} [details] — arbitrary additional context
 * @returns {Promise<{ activityId: string }>}
 */
export async function appendActivity(issueId, action, actorId, details = null) {
  if (!issueId) throw new Error('issueId is required');
  if (!action) throw new Error('action is required');

  const activityId = crypto.randomUUID();
  const key = activityHistoryKey(issueId, activityId);
  const record = omitNullDeclaredFields({
    issueId,
    activityId,
    createdAt: forgeTimestamp(),
    action,
    actorId: actorId || null,
    details: details || null
  });

  await createRecord('activity-history', key, record);
  return { activityId };
}
