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

export const MockupUiTab = ({ issueContext, workflowState, refreshWorkflowState, onContinue }) => {
  const [mockupUrl, setMockupUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const issueId = issueContext?.issueId;
  const requirementVersionId = workflowState?.currentRequirementVersionId;
  const solutionVersionId = workflowState?.currentSolutionVersionId;
  const hasValidPrerequisites = Boolean(
    requirementVersionId && solutionVersionId && workflowState?.currentApprovalId
  );

  async function completeStep(noMockupRequired) {
    setBusy(true);
    setError(null);
    try {
      const result = await invoke('completeMockupStep', {
        issueId,
        mockupUrl: noMockupRequired ? undefined : mockupUrl.trim(),
        noMockupRequired
      });
      if (result?.error) throw new Error(result.error);

      await refreshWorkflowState?.();
      onContinue?.();
    } catch (failure) {
      setError(failure?.message || 'Unable to complete the mockup step.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack>
      <Stack>
        <Heading size="small">Current Versions</Heading>
        {requirementVersionId ? (
          <Inline>
            <Text>Requirement version:</Text>
            <Lozenge appearance="inprogress">{requirementVersionId}</Lozenge>
          </Inline>
        ) : (
          <SectionMessage appearance="warning">
            <Text>Extract a requirement before completing this step.</Text>
          </SectionMessage>
        )}
        {solutionVersionId ? (
          <Inline>
            <Text>Solution version:</Text>
            <Lozenge appearance="inprogress">{solutionVersionId}</Lozenge>
          </Inline>
        ) : (
          <SectionMessage appearance="warning">
            <Text>Generate a solution before completing this step.</Text>
          </SectionMessage>
        )}
      </Stack>

      {!workflowState?.currentApprovalId && (
        <SectionMessage appearance="warning">
          <Text>Approve the requirement and solution before completing the mockup step.</Text>
        </SectionMessage>
      )}

      <TextArea
        label="Figma or design tool link"
        value={mockupUrl}
        onChange={(event) => setMockupUrl(event.target.value)}
        isDisabled={busy}
        placeholder="https://www.figma.com/..."
      />
      <Text>Use an HTTPS link to Figma or another design tool, or mark that a mockup is not required.</Text>

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      <Inline>
        <Button
          appearance="primary"
          isDisabled={!issueId || !hasValidPrerequisites || !mockupUrl.trim() || busy}
          onClick={() => completeStep(false)}
        >
          {busy ? 'Saving…' : 'Approve design link'}
        </Button>
        <Button
          appearance="default"
          isDisabled={!issueId || !hasValidPrerequisites || busy}
          onClick={() => completeStep(true)}
        >
          {busy ? 'Saving…' : 'No Figma required'}
        </Button>
      </Inline>
    </Stack>
  );
};