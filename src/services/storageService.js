import { kvs } from '@forge/kvs';

// ---------------------------------------------------------------------------
// Key helpers — pattern: {prefix}:{issueId}:{id}
// ---------------------------------------------------------------------------

/** @param {string} issueId */
export function workflowStateKey(issueId) {
  return `ws:${issueId}:current`;
}

/** @param {string} issueId @param {string} versionId */
export function requirementVersionKey(issueId, versionId) {
  return `rv:${issueId}:${versionId}`;
}

/** @param {string} issueId @param {string} versionId */
export function solutionVersionKey(issueId, versionId) {
  return `sv:${issueId}:${versionId}`;
}

/** @param {string} issueId @param {string} versionId */
export function mockupVersionKey(issueId, versionId) {
  return `mv:${issueId}:${versionId}`;
}

/** @param {string} issueId @param {string} approvalId */
export function approvalKey(issueId, approvalId) {
  return `ap:${issueId}:${approvalId}`;
}

/** @param {string} issueId @param {string} approvalId */
export function mockupApprovalKey(issueId, approvalId) {
  return `ma:${issueId}:${approvalId}`;
}

/** @param {string} issueId @param {string} activityId */
export function activityHistoryKey(issueId, activityId) {
  return `ah:${issueId}:${activityId}`;
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

/**
 * Write-once helper using keyPolicy FAIL_IF_EXISTS.
 * Used for all immutable entities (requirement-version, solution-version, etc.)
 *
 * @param {string} entityName
 * @param {string} key
 * @param {object} record
 * @returns {Promise<void>}
 */
export async function createRecord(entityName, key, record) {
  await kvs.entity(entityName).set(key, omitNullDeclaredFields(record), { keyPolicy: 'FAIL_IF_EXISTS' });
}

/**
 * Merge-patch update for the mutable workflow-state singleton.
 * Reads the current state, merges the patch, and writes back with OVERRIDE.
 *
 * @param {string} issueId
 * @param {object} patch — fields to merge into the current state
 * @returns {Promise<object>} — the updated workflow state
 */
export async function updateWorkflowState(issueId, patch) {
  if (!issueId) throw new Error('issueId is required');
  const key = workflowStateKey(issueId);
  const existing = (await kvs.entity('workflow-state').get(key)) || {};
  const updated = omitNullDeclaredFields({
    ...existing,
    ...patch,
    issueId
  });
  delete updated.updatedAt;
  await kvs.entity('workflow-state').set(key, updated, { keyPolicy: 'OVERRIDE' });
  return kvs.entity('workflow-state').get(key);
}

/**
 * Query the by-issue partition index for a given entity.
 *
 * @param {string} entityName
 * @param {string} issueId
 * @param {{ limit?: number, cursor?: string }} [options]
 * @returns {Promise<{ results: object[], nextCursor?: string }>}
 */
export async function queryByIssue(entityName, issueId, { limit, cursor } = {}) {
  const queryOptions = {
    partition: [{ issueId }],
    orderByKey: 'ASC'
  };
  if (limit != null) queryOptions.limit = limit;
  if (cursor != null) queryOptions.cursor = cursor;

  const result = await kvs.entity(entityName).query(queryOptions);
  return result;
}

// ---------------------------------------------------------------------------
// Workflow_State — backward-compatible API
// ---------------------------------------------------------------------------

/**
 * Get the current workflow state for an issue.
 *
 * @param {string} issueId
 * @returns {Promise<object|null>}
 */
export async function getWorkflowState(issueId) {
  if (!issueId) throw new Error('issueId is required');
  return (await kvs.entity('workflow-state').get(workflowStateKey(issueId))) || null;
}

/**
 * Save (replace) the workflow state for an issue.
 * Kept for backward compatibility with requirementService.js.
 *
 * @param {string} issueId
 * @param {object} state
 * @returns {Promise<object|null>}
 */
export async function saveWorkflowState(issueId, state) {
  const payload = omitNullDeclaredFields({ ...state, issueId });
  delete payload.updatedAt;
  await kvs.entity('workflow-state').set(workflowStateKey(issueId), payload, { keyPolicy: 'OVERRIDE' });
  return getWorkflowState(issueId);
}

/**
 * Get the current timestamp as seconds since epoch, which fits Forge integer fields.
 *
 * @returns {number}
 */
export function forgeTimestamp() {
  const secondsSinceEpoch = Math.trunc(Number(Date.now()) / 1000);
  return Number.isSafeInteger(secondsSinceEpoch) ? secondsSinceEpoch : 1;
}

/**
 * Omit null or undefined fields from a record.
 *
 * @param {object} record
 * @returns {object}
 */
export function omitNullDeclaredFields(record) {
  const sanitized = { ...record };
  Object.keys(sanitized).forEach((key) => {
    if (sanitized[key] === null || sanitized[key] === undefined) {
      delete sanitized[key];
    }
  });
  return sanitized;
}
