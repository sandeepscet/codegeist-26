import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Heading,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  useProductContext
} from '@forge/react';
import { invoke, events } from '@forge/bridge';

export const IssuePanel = () => {
  const context = useProductContext();
  const [workflow, setWorkflow] = useState(null);
  const [error, setError] = useState(null);

  const loadWorkflow = (ctx) => {
    const issueId = ctx?.extension?.issue?.id || ctx?.issue?.id;
    if (!issueId) return;

    Promise.all([
      invoke('getIssueContext', { platformContext: ctx }),
      invoke('getWorkflowState', { issueId })
    ]).then(([issueContext, workflowState]) => {
      setWorkflow({ ...workflowState, issueContext });
    }).catch((failure) => {
      setError(failure?.message || 'Unable to load ProductFlow workflow state');
    });
  };

  useEffect(() => {
    if (!context) return;

    // Initial load
    loadWorkflow(context);

    // Re-load when the Jira issue changes (status transitions, field updates, etc.)
    const unsubscribe = events.on('JIRA_ISSUE_CHANGED', () => {
      loadWorkflow(context);
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [context]);

  if (error) {
    return <SectionMessage appearance="negative" title="ProductFlow unavailable"><Text>{error}</Text></SectionMessage>;
  }

  if (!workflow) return <Text>Loading ProductFlow…</Text>;

  return (
    <Stack>
      <Heading size="small">ProductFlow</Heading>
      <Lozenge appearance="inprogress">{workflow.status || 'TODO'}</Lozenge>
      <Text>{workflow.issueContext?.summary || 'Open ProductFlow to begin'}</Text>
      <Text>Next action: {workflow.nextAction || 'Extract and save a requirement'}</Text>
      <Text>Open the issue action menu and choose “Open ProductFlow”.</Text>
    </Stack>
  );
};

ForgeReconciler.render(<IssuePanel />);
