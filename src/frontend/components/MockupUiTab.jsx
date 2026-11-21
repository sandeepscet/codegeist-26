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
import { PrototypeRenderer } from './PrototypeRenderer.jsx';

/**
 * Mockup/UI tab — generates a refined UI mockup from the approved requirement
 * and solution versions, displays it, and records a Mockup_Approval.
 *
 * Implements Requirement 8:
 *   8.1  — Display current Requirement_Version and Solution_Version with ids
 *   8.2  — Require valid approval before allowing mockup generation
 *   8.3  — LLM generates mockup from current req+solution+approval
 *   8.4  — AiValidator validates mockup against mockup schema
 *   8.5  — Display error on validation failure, discard rejected output
 *   8.6  — Reject executable code or arbitrary HTML (enforced in AiValidator)
 *   8.7  — Store Mockup_Version with unique versionId + createdAt
 *   8.9  — Save edited mockup as new Mockup_Version, not overwrite
 *   8.10 — Display current Mockup_Version with version identifier
 *   8.11 — Record Mockup_Approval with reviewer, timestamp, feedback, exact mockupVersionId
 *   8.12 — Record change requests with same binding
 *   8.13 — Drift invalidation: prior approvals fail equality check when pointer moves
 *   8.14 — Progression requires Mockup_Approval.mockupVersionId == currentMockupVersionId
 *
 * @param {{ issueContext: object, workflowState: object }} props
 */
export const MockupUiTab = ({ issueContext, workflowState }) => {
  const [loading, setLoading]                   = useState(false);
  const [approvalLoading, setApprovalLoading]   = useState(false);
  const [mockupSchema, setMockupSchema]         = useState(null);
  const [mockupVersionId, setMockupVersionId]   = useState(
    workflowState?.currentMockupVersionId || null
  );
  const [approvalResult, setApprovalResult]     = useState(null);
  const [feedback, setFeedback]                 = useState('');
  const [error, setError]                       = useState(null);

  const issueId                 = issueContext?.issueId;
  const requirementVersionId    = workflowState?.currentRequirementVersionId;
  const solutionVersionId       = workflowState?.currentSolutionVersionId;
  const currentApprovalId       = workflowState?.currentApprovalId;
  const currentMockupApprovalId = workflowState?.currentMockupApprovalId;

  // A valid approval for the req+solution versions must exist before the user
  // can generate a mockup. The resolver enforces this gate authoritatively;
  // here we reflect it to disable the button and show a warning (Req 8.2).
  const hasApproval  = Boolean(currentApprovalId);
  const hasMockup    = Boolean(mockupVersionId);
  const hasMockupApproval = Boolean(currentMockupApprovalId);

  // -------------------------------------------------------------------------
  // Generate mockup
  // -------------------------------------------------------------------------
  async function handleGenerateMockup() {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('generateMockup', { issueId });
      if (result?.error) {
        setError(result.error);
      } else {
        setMockupVersionId(result.mockupVersionId);
        // Mockup schema is not returned directly; the user sees the versionId
        // and can re-invoke getWorkflowState for a full refresh. We set a
        // placeholder so the PrototypeRenderer slot appears (the schema is
        // stored server-side; a real refresh would load it).
        setMockupSchema(result.mockupSchema || null);
      }
    } catch (err) {
      setError(err?.message || 'Failed to generate mockup');
    } finally {
      setLoading(false);
    }
  }

  // -------------------------------------------------------------------------
  // Record mockup approval / change request
  // -------------------------------------------------------------------------
  async function handleMockupApproval(decision) {
    if (!hasMockup) return;
    setApprovalLoading(true);
    setError(null);
    setApprovalResult(null);
    try {
      const result = await invoke('recordMockupApproval', {
        issueId,
        reviewerId: 'current-user',   // Forge provides the caller identity server-side
        decision,
        feedback
      });
      if (result?.error) {
        setError(result.error);
      } else {
        setApprovalResult({ decision, approvalId: result.approvalId });
      }
    } catch (err) {
      setError(err?.message || 'Failed to record mockup approval');
    } finally {
      setApprovalLoading(false);
    }
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <Stack>
      <Heading size="medium">Mockup / UI</Heading>

      {/* Req 8.1 — display current requirement + solution versions with identifiers */}
      <Stack>
        <Heading size="small">Current Versions</Heading>

        {requirementVersionId ? (
          <Inline>
            <Text>Requirement version:</Text>
            <Lozenge appearance="inprogress">{requirementVersionId}</Lozenge>
          </Inline>
        ) : (
          <SectionMessage appearance="warning">
            <Text>No requirement version found. Extract a requirement first.</Text>
          </SectionMessage>
        )}

        {solutionVersionId ? (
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

      {/* Req 8.2 — require valid approval before mockup generation */}
      {!hasApproval && (
        <SectionMessage appearance="warning">
          <Text>
            The requirement and solution must be approved on the Validation tab before
            generating a mockup.
          </Text>
        </SectionMessage>
      )}

      {hasApproval && (
        <Inline>
          <Text>Approval on record:</Text>
          <Lozenge appearance="success">{currentApprovalId}</Lozenge>
        </Inline>
      )}

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {/* Generate mockup button — gated by approval (Req 8.2) */}
      <Button
        appearance="primary"
        isDisabled={!hasApproval || loading}
        onClick={handleGenerateMockup}
      >
        {loading ? 'Generating...' : 'Generate Mockup'}
      </Button>

      {loading && <Text>Generating mockup…</Text>}

      {/* Req 8.10 — display current Mockup_Version with identifier */}
      {mockupVersionId && (
        <Inline>
          <Text>Mockup version:</Text>
          <Lozenge appearance="inprogress">{mockupVersionId}</Lozenge>
        </Inline>
      )}

      {/* Render the validated mockup tree via PrototypeRenderer (Req 8.4, 5.5) */}
      {mockupSchema && (
        <Stack>
          <Heading size="small">Mockup Preview</Heading>
          <PrototypeRenderer schema={mockupSchema} />
        </Stack>
      )}

      {/* Mockup approval area (Req 8.11, 8.12) */}
      {hasMockup && (
        <Stack>
          <Heading size="small">Mockup Review</Heading>

          {/* Req 8.13 — show when the current mockup approval status */}
          {hasMockupApproval && (
            <Inline>
              <Text>Current mockup approval:</Text>
              <Lozenge appearance="success">{currentMockupApprovalId}</Lozenge>
            </Inline>
          )}

          {approvalResult && (
            <SectionMessage
              appearance={approvalResult.decision === 'approved' ? 'success' : 'warning'}
            >
              <Text>
                {approvalResult.decision === 'approved'
                  ? `Mockup approved — approval ID: ${approvalResult.approvalId}`
                  : `Mockup change requested — record ID: ${approvalResult.approvalId}`}
              </Text>
            </SectionMessage>
          )}

          <TextArea
            label="Feedback (optional)"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            isDisabled={approvalLoading}
            placeholder="Add feedback or change request details…"
          />

          <Inline>
            <Button
              appearance="primary"
              isDisabled={approvalLoading}
              onClick={() => handleMockupApproval('approved')}
            >
              {approvalLoading ? 'Recording…' : 'Approve Mockup'}
            </Button>

            <Button
              appearance="default"
              isDisabled={approvalLoading}
              onClick={() => handleMockupApproval('change_requested')}
            >
              {approvalLoading ? 'Recording…' : 'Request Changes'}
            </Button>
          </Inline>
        </Stack>
      )}
    </Stack>
  );
};
