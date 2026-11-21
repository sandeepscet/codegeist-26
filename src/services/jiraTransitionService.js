import { asUser, route } from '@forge/api';

// ---------------------------------------------------------------------------
// getAvailableTransitions
// ---------------------------------------------------------------------------

/**
 * Retrieves the available transitions for a Jira issue.
 *
 * @param {string} issueKey
 * @returns {Promise<{ transitions: Array<{ id: string, name: string, to: { name: string, statusCategory: object } }> } | { error: string }>}
 */
export async function getAvailableTransitions(issueKey) {
  if (!issueKey) return { error: 'issueKey is required' };

  try {
    const response = await asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}/transitions`
    );

    if (!response.ok) {
      return { error: `Failed to get transitions: HTTP ${response.status}` };
    }

    const data = await response.json();
    return { transitions: data.transitions || [] };
  } catch (err) {
    return { error: `Failed to get transitions: ${err.message}` };
  }
}

// ---------------------------------------------------------------------------
// transitionToStatus
// ---------------------------------------------------------------------------

/**
 * Transitions a Jira issue to the target status by discovering available
 * transitions and matching by `to.name === targetStatusName` (case-sensitive).
 *
 * Transition safety (Req 10.1, 10.2, 10.3, 10.5):
 *   1. Calls getAvailableTransitions(issueKey)
 *   2. Finds the transition where transition.to.name === targetStatusName (case-sensitive)
 *   3. If none found → returns { error } without touching Workflow_State
 *   4. If found → POSTs the transition
 *   5. Returns { ok: true, transitionId: id } on success
 *
 * Never assumes fixed status names or transition IDs (Req 10.5).
 *
 * @param {string} issueKey
 * @param {string} targetStatusName — exact status name to match (case-sensitive)
 * @returns {Promise<{ ok: true, transitionId: string } | { error: string }>}
 */
export async function transitionToStatus(issueKey, targetStatusName) {
  if (!issueKey) return { error: 'issueKey is required' };
  if (!targetStatusName) return { error: 'targetStatusName is required' };

  // Step 1: discover available transitions
  const result = await getAvailableTransitions(issueKey);
  if (result.error) {
    return { error: result.error };
  }

  const { transitions } = result;

  // Step 2: find the transition by exact to.name match (case-sensitive, Req 10.5)
  const match = transitions.find(
    (t) => t.to && t.to.name === targetStatusName
  );

  // Step 3: if no match, return error without modifying Workflow_State (Req 10.3, 10.4)
  if (!match) {
    return {
      error: `Transition to "${targetStatusName}" is not available. Available transitions: ${transitions.map((t) => t.to?.name || t.name).join(', ') || 'none'}`
    };
  }

  // Step 4: execute the matched transition
  try {
    const response = await asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}/transitions`,
      {
        method: 'POST',
        body: JSON.stringify({ transition: { id: match.id } }),
        headers: { 'Content-Type': 'application/json' }
      }
    );

    if (!response.ok) {
      return { error: `Transition failed: HTTP ${response.status}` };
    }

    return { ok: true, transitionId: match.id };
  } catch (err) {
    return { error: `Transition failed: ${err.message}` };
  }
}
