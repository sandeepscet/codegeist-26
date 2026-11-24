import React, { useState } from 'react';
import {
  Button,
  Heading,
  SectionMessage,
  Stack,
  Text,
  TextArea
} from '@forge/react';
import { invoke } from '@forge/bridge';

/**
 * Solution tab — generates and displays solutions and interactive prototypes.
 *
 * @param {{ issueContext: object, workflowState: object }} props
 */
export const SolutionTab = ({ issueContext, workflowState, refreshWorkflowState }) => {
  const [loading, setLoading]               = useState(false);
  const [solution, setSolution]             = useState(null);
  const [solutionVersionId, setSolutionVersionId] = useState(
    workflowState?.currentSolutionVersionId || null
  );
  const [error, setError]                   = useState(null);

  const issueId            = issueContext?.issueId;
  const requirementVersionId = workflowState?.currentRequirementVersionId;

  // -------------------------------------------------------------------------
  // Generate Solution
  // -------------------------------------------------------------------------
  async function handleGenerateSolution() {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('generateSolution', {
        issueId,
        requirementVersionId,
        contextEvidence: workflowState?.selectedEvidence || []
      });
      if (result?.error) {
        setError(result.error);
      } else {
        setSolutionVersionId(result.versionId);
        setSolution(result);
        await refreshWorkflowState?.();
      }
    } catch (err) {
      setError(err?.message || 'Failed to generate solution');
    } finally {
      setLoading(false);
    }
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <Stack>
      {requirementVersionId ? (
        <Text>Requirement version: {requirementVersionId}</Text>
      ) : (
        <SectionMessage appearance="warning">
          <Text>No requirement version found. Extract a requirement first.</Text>
        </SectionMessage>
      )}

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      <Button
        isDisabled={!requirementVersionId || loading}
        onClick={handleGenerateSolution}
      >
        {loading ? 'Generating...' : 'Generate Solution'}
      </Button>

      {loading && <Text>Generating solution…</Text>}

      {solutionVersionId && (
        <Text>Solution version: {solutionVersionId}</Text>
      )}

      {solution?.description && (
        <Stack>
          <Heading size="small">Description</Heading>
          <Text>{solution.description}</Text>
        </Stack>
      )}

      {solution?.approach && (
        <Stack>
          <Heading size="small">Approach</Heading>
          <Text>{solution.approach}</Text>
        </Stack>
      )}

    </Stack>
  );
};
