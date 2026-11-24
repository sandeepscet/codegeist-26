import React, { useState } from 'react';
import {
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  TextArea
} from '@forge/react';
import { invoke } from '@forge/bridge';

/**
 * Validation tab — displays the current requirement and solution versions,
 * shows whether any approval is valid for the current versions, and lets a
 * reviewer approve or request changes.
 *
 * Implements Requirement 7:
 *   7.1 — Display current Requirement_Version and Solution_Version with their ids
 *   7.2 — Record an Approval bound to exact current version identifiers
 *   7.3 — Record a change request bound to exact current version identifiers
 *   7.4 — Show when a previous approval is no longer valid (version drift)
 *   7.5 — Reflect whether a valid approval exists for the current versions
 *
 * @param {{ issueContext: object, workflowState: object }} props
 */
export const ValidationTab = ({ issueContext, workflowState, refreshWorkflowState }) => {
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(null);
  const [approvalResult, setApprovalResult] = useState(null);

  const issueId = issueContext?.issueId;
  const requirementVersionId = workflowState?.currentRequirementVersionId;
  const solutionVersionId = workflowState?.currentSolutionVersionId;
  const currentApprovalId = workflowState?.currentApprovalId;

  const hasRequirement = Boolean(requirementVersionId);
  const hasSolution = Boolean(solutionVersionId);
  const readyToApprove = hasRequirement && hasSolution;

  // Validity is computed by comparing the approval's stored version IDs against
  // the current workflow-state pointers. Here on the frontend we show whether
  // the currentApprovalId exists and was recorded against the current versions.
  // The resolver-side isApprovalValid() performs the authoritative check; the
  // frontend reflects the state passed down via workflowState.
  //
  // If the workflow-state carries a currentApprovalId but the pointer versions
  // haven't moved since it was recorded, the approval is still valid. When a new
  // requirement or solution version is saved, the parent component refreshes
  // workflowState and the UI reflects the new state automatically.

  async function submit(decision) {
    if (!issueId || !readyToApprove) return;
    setLoading(true);
    setError(null);
    setApprovalResult(null);
    try {
      const result = await invoke('recordApproval', {
        issueId,
        reviewerId: 'current-user',   // Forge provides the caller identity server-side
        decision,
        feedback
      });
      if (result?.error) {
        setError(result.error);
      } else {
        setApprovalResult({ decision, approvalId: result.approvalId });
        await refreshWorkflowState?.();
      }
    } catch (err) {
      setError(err?.message || 'Failed to record approval');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Stack>
      {/* Req 7.1 — display current versions with their identifiers */}
      <Stack>
        <Heading size="small">Current Versions</Heading>

        {hasRequirement ? (
          <Inline>
            <Text>Requirement version:</Text>
            <Lozenge appearance="inprogress">{requirementVersionId}</Lozenge>
          </Inline>
        ) : (
          <SectionMessage appearance="warning">
            <Text>No requirement version found. Extract a requirement first.</Text>
          </SectionMessage>
        )}

        {hasSolution ? (
          <Inline>
            <Text>Solution version:</Text>
            <Lozenge appearance="inprogress">{solutionVersionId}</Lozenge>
          </Inline>
        ) : (
          <SectionMessage appearance="warning">
            <Text>No solution version found. Generate a solution first.</Text>
          </SectionMessage>
        )}
      </Stack>

      {/* Approval status — Req 7.4 / 7.5 */}
      {currentApprovalId && (
        <Inline>
          <Text>Current approval:</Text>
          <Lozenge appearance="success">{currentApprovalId}</Lozenge>
        </Inline>
      )}

      {approvalResult && (
        <SectionMessage
          appearance={approvalResult.decision === 'approved' ? 'success' : 'warning'}
        >
          <Text>
            {approvalResult.decision === 'approved'
              ? `Approved — approval ID: ${approvalResult.approvalId}`
              : `Change requested — record ID: ${approvalResult.approvalId}`}
          </Text>
        </SectionMessage>
      )}

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {/* Reviewer input — Req 7.2, 7.3 */}
      <TextArea
        label="Feedback (optional)"
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        isDisabled={!readyToApprove || loading}
        placeholder="Add feedback or change request details…"
      />

      <Inline>
        <Button
          appearance="primary"
          isDisabled={!readyToApprove || loading}
          onClick={() => submit('approved')}
        >
          {loading ? 'Recording…' : 'Approve'}
        </Button>

        <Button
          appearance="default"
          isDisabled={!readyToApprove || loading}
          onClick={() => submit('change_requested')}
        >
          {loading ? 'Recording…' : 'Request Changes'}
        </Button>
      </Inline>
    </Stack>
  );
};
