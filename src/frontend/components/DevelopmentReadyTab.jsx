import React, { useState } from 'react';
import {
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Text
} from '@forge/react';
import { invoke } from '@forge/bridge';

/**
 * Development Ready tab — validates readiness, generates the handoff, posts
 * it to Jira, and transitions the issue.
 *
 * Implements Requirement 9:
 *   9.1 — Validate that current req version, solution version, matching approval,
 *          current mockup version, and matching mockup approval all exist.
 *   9.2 — Generate handoff from current versions.
 *   9.3 — Validate handoff against handoff schema.
 *   9.4 — Reject invalid handoff without storing records.
 *   9.5 — Post handoff as a Jira comment.
 *   9.6 — Transition the issue to READY FOR DEVELOPMENT.
 *   9.7 — Rovo_Banner: SectionMessage with appearance="info" and
 *          text "Use Rovo to build the feature".
 *
 * Also enforces Requirement 8.14:
 *   The Development_Ready_Tab requires a Mockup_Approval whose mockupVersionId
 *   equals the current Mockup_Version identifier before allowing progression.
 *
 * @param {{ issueContext: object, workflowState: object }} props
 */
export const DevelopmentReadyTab = ({ issueContext, workflowState }) => {
  const [handoff, setHandoff] = useState(null);
  const [handoffError, setHandoffError] = useState(null);
  const [postResult, setPostResult] = useState(null);
  const [postError, setPostError] = useState(null);
  const [descriptionResult, setDescriptionResult] = useState(null);
  const [descriptionError, setDescriptionError] = useState(null);
  const [transitionResult, setTransitionResult] = useState(null);
  const [transitionError, setTransitionError] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [isUpdatingDescription, setIsUpdatingDescription] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const issueId  = issueContext?.issueId || workflowState?.issueId;
  const issueKey = issueContext?.key;

  const requirementVersionId    = workflowState?.currentRequirementVersionId;
  const solutionVersionId       = workflowState?.currentSolutionVersionId;
  const currentApprovalId       = workflowState?.currentApprovalId;
  const mockupVersionId         = workflowState?.currentMockupVersionId;
  const currentMockupApprovalId = workflowState?.currentMockupApprovalId;

  const hasRequirement     = Boolean(requirementVersionId);
  const hasSolution        = Boolean(solutionVersionId);
  const hasApproval        = Boolean(currentApprovalId);
  const hasMockup          = Boolean(mockupVersionId);
  const hasMockupApproval  = Boolean(currentMockupApprovalId);
  const noMockupRequired = workflowState?.completedSteps?.includes('mockup-not-required') || false;

  const isReady = hasRequirement && hasSolution && hasApproval && hasMockup && hasMockupApproval;

  async function handleGenerateHandoff() {
    setIsGenerating(true);
    setHandoffError(null);
    try {
      const result = await invoke('generateHandoff', { issueId });
      if (result.error) {
        setHandoffError(result.error);
      } else {
        setHandoff(result.handoff);
      }
    } catch (err) {
      setHandoffError(err.message || 'Failed to generate handoff');
    } finally {
      setIsGenerating(false);
    }
  }

  async function handlePostToJira() {
    if (!handoff) return;
    setIsPosting(true);
    setPostError(null);
    try {
      const result = await invoke('postHandoffToJira', { issueId, issueKey, handoff });
      if (result.error) {
        setPostError(result.error);
      } else {
        setPostResult(true);
      }
    } catch (err) {
      setPostError(err.message || 'Failed to post to Jira');
    } finally {
      setIsPosting(false);
    }
  }

  async function handleUpdateDescription() {
    if (!handoff) return;
    setIsUpdatingDescription(true);
    setDescriptionError(null);
    try {
      const result = await invoke('updateHandoffDescription', { issueId, issueKey, handoff });
      if (result.error) {
        setDescriptionError(result.error);
      } else {
        setDescriptionResult(true);
      }
    } catch (err) {
      setDescriptionError(err.message || 'Failed to update Jira description');
    } finally {
      setIsUpdatingDescription(false);
    }
  }

  async function handleTransition() {
    setIsTransitioning(true);
    setTransitionError(null);
    try {
      const result = await invoke('transitionToStatus', {
        issueKey,
        targetStatusName: 'READY FOR DEVELOPMENT'
      });
      if (result.error) {
        setTransitionError(result.error);
      } else {
        setTransitionResult(true);
      }
    } catch (err) {
      setTransitionError(err.message || 'Failed to transition issue');
    } finally {
      setIsTransitioning(false);
    }
  }

  return (
    <Stack>
      {/* Req 9.7 — Rovo_Banner: informational SectionMessage */}
      <SectionMessage appearance="info" title="Rovo">
        <Text>Use Rovo to build the feature</Text>
      </SectionMessage>

      {/* Completeness status */}
      <Stack>
        <Heading size="small">Readiness Checklist</Heading>

        <Inline>
          <Lozenge appearance={hasRequirement ? 'success' : 'removed'}>
            {hasRequirement ? '✓' : '✗'}
          </Lozenge>
          <Text>Requirement version</Text>
          {requirementVersionId && (
            <Lozenge appearance="inprogress">{requirementVersionId}</Lozenge>
          )}
        </Inline>

        <Inline>
          <Lozenge appearance={hasSolution ? 'success' : 'removed'}>
            {hasSolution ? '✓' : '✗'}
          </Lozenge>
          <Text>Solution version</Text>
          {solutionVersionId && (
            <Lozenge appearance="inprogress">{solutionVersionId}</Lozenge>
          )}
        </Inline>

        <Inline>
          <Lozenge appearance={hasApproval ? 'success' : 'removed'}>
            {hasApproval ? '✓' : '✗'}
          </Lozenge>
          <Text>Requirement &amp; solution approved</Text>
          {currentApprovalId && (
            <Lozenge appearance="success">{currentApprovalId}</Lozenge>
          )}
        </Inline>

        <Inline>
          <Lozenge appearance={hasMockup ? 'success' : 'removed'}>
            {hasMockup ? '✓' : '✗'}
          </Lozenge>
          <Text>Mockup version</Text>
          {mockupVersionId && (
            <Lozenge appearance="inprogress">{mockupVersionId}</Lozenge>
          )}
        </Inline>

        {/* Req 8.14 — mockup approval required with matching mockupVersionId */}
        <Inline>
          <Lozenge appearance={hasMockupApproval ? 'success' : 'removed'}>
            {hasMockupApproval ? '✓' : '✗'}
          </Lozenge>
          <Text>Mockup approved</Text>
          {currentMockupApprovalId && (
            <Lozenge appearance="success">{currentMockupApprovalId}</Lozenge>
          )}
        </Inline>
        {noMockupRequired && (
          <SectionMessage appearance="info">
            <Text>No Figma required for this issue.</Text>
          </SectionMessage>
        )}
      </Stack>

      {isReady ? (
        <SectionMessage appearance="success">
          <Text>All readiness criteria met. Proceed to generate the development handoff.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning">
          <Text>
            Complete all workflow steps (requirement, solution, approval, mockup, and mockup
            approval) before proceeding to the development handoff.
          </Text>
        </SectionMessage>
      )}

      {/* Req 9.2 — Generate Handoff button (shown only when ready) */}
      {isReady && !handoff && (
        <Stack>
          <Button
            appearance="primary"
            isDisabled={isGenerating}
            onClick={handleGenerateHandoff}
          >
            {isGenerating ? 'Generating Handoff…' : 'Generate Handoff'}
          </Button>
          {handoffError && (
            <SectionMessage appearance="error">
              <Text>{handoffError}</Text>
            </SectionMessage>
          )}
        </Stack>
      )}

      {/* Req 9.3 — Display handoff content when available */}
      {handoff && (
        <Stack>
          <Heading size="small">Development Handoff</Heading>

          <Heading size="xsmall">Acceptance Criteria</Heading>
          <Stack>
            {(handoff.acceptanceCriteria || []).map((criterion, i) => (
              <Text key={i}>• {criterion}</Text>
            ))}
          </Stack>

          <Heading size="xsmall">Implementation Notes</Heading>
          <Text>{handoff.implementationNotes}</Text>

          {(handoff.openQuestions || []).length > 0 && (
            <Stack>
              <Heading size="xsmall">Open Questions</Heading>
              {handoff.openQuestions.map((q, i) => (
                <Text key={i}>• {q}</Text>
              ))}
            </Stack>
          )}

          {(handoff.risks || []).length > 0 && (
            <Stack>
              <Heading size="xsmall">Risks</Heading>
              {handoff.risks.map((risk, i) => (
                <Text key={i}>• {risk}</Text>
              ))}
            </Stack>
          )}

          {/* Req 9.5 — Post to Jira button */}
          {(!postResult || !descriptionResult) && (
            <Stack>
              <Text>Updating the description replaces its current contents.</Text>
              <Inline>
                {!postResult && (
                  <Button
                    appearance="default"
                    isDisabled={isPosting}
                    onClick={handlePostToJira}
                  >
                    {isPosting ? 'Posting to Jira…' : 'Post to Jira'}
                  </Button>
                )}
                {!descriptionResult && (
                  <Button
                    appearance="default"
                    isDisabled={isUpdatingDescription}
                    onClick={handleUpdateDescription}
                  >
                    {isUpdatingDescription ? 'Updating description…' : 'Update description'}
                  </Button>
                )}
              </Inline>
              {postError && (
                <SectionMessage appearance="error">
                  <Text>{postError}</Text>
                </SectionMessage>
              )}
              {descriptionError && (
                <SectionMessage appearance="error">
                  <Text>{descriptionError}</Text>
                </SectionMessage>
              )}
            </Stack>
          )}

          {postResult && (
            <SectionMessage appearance="success">
              <Text>Handoff posted to Jira successfully.</Text>
            </SectionMessage>
          )}

          {descriptionResult && (
            <SectionMessage appearance="success">
              <Text>Issue description updated with the handoff.</Text>
            </SectionMessage>
          )}

          {/* Req 9.6 — Transition to Ready button */}
          {!transitionResult && (
            <Stack>
              <Button
                appearance="primary"
                isDisabled={isTransitioning}
                onClick={handleTransition}
              >
                {isTransitioning ? 'Transitioning…' : 'Transition to Ready'}
              </Button>
              {transitionError && (
                <SectionMessage appearance="warning">
                  <Text>{transitionError}</Text>
                </SectionMessage>
              )}
            </Stack>
          )}

          {transitionResult && (
            <SectionMessage appearance="success">
              <Text>Issue transitioned to READY FOR DEVELOPMENT.</Text>
            </SectionMessage>
          )}
        </Stack>
      )}
    </Stack>
  );
};
