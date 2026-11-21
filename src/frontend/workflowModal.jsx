import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  ProgressTracker,
  SectionMessage,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  TextArea,
  Text,
  useProductContext
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { ProductContextTab } from './components/ProductContextTab.jsx';
import { SolutionTab } from './components/SolutionTab.jsx';
import { ValidationTab } from './components/ValidationTab.jsx';
import { MockupUiTab } from './components/MockupUiTab.jsx';
import { DevelopmentReadyTab } from './components/DevelopmentReadyTab.jsx';

const TAB_NAMES = [
  'Requirement',
  'Product Context',
  'Solution',
  'Validation',
  'Mockup/UI',
  'Development Ready'
];

export const WorkflowModal = () => {
  const context = useProductContext();
  const [issueContext, setIssueContext] = useState(null);
  const [workflowState, setWorkflowState] = useState(null);

  useEffect(() => {
    if (!context) return;

    const issueId = context.extension?.issue?.id || context.issue?.id;
    Promise.all([
      invoke('getIssueContext', { platformContext: context }),
      issueId ? invoke('getWorkflowState', { issueId }) : Promise.resolve(null)
    ])
      .then(([nextIssueContext, nextWorkflowState]) => {
        setIssueContext(nextIssueContext);
        setWorkflowState(nextWorkflowState);
      })
      .catch(() => {
        setIssueContext(null);
        setWorkflowState(null);
      });
  }, [context]);

  const progressItems = TAB_NAMES.map((label, index) => ({
    id: `tab-${index}`,
    label,
    percentageComplete: index === 0 ? 100 : 0,
    status: index === 0 ? 'current' : 'unvisited',
    noLink: true
  }));

  return (
    <Stack>
      <Heading size="large">ProductFlow</Heading>
      {issueContext && (
        <Text>{issueContext.key} — {issueContext.summary} ({issueContext.status})</Text>
      )}
      <ProgressTracker items={progressItems} label="ProductFlow progress" />
      <Tabs>
        <TabList>
          {TAB_NAMES.map((label) => <Tab key={label} label={label} />)}
        </TabList>
        {TAB_NAMES.map((label) => (
          <TabPanel key={label}>
            {label === 'Requirement' ? (
              <RequirementEntry
                issueContext={issueContext}
                workflowState={workflowState}
                onWorkflowStateChange={setWorkflowState}
              />
            ) : label === 'Product Context' ? (
              <ProductContextTab issueContext={issueContext} workflowState={workflowState} />
            ) : label === 'Solution' ? (
              <SolutionTab issueContext={issueContext} workflowState={workflowState} />
            ) : label === 'Validation' ? (
              <ValidationTab issueContext={issueContext} workflowState={workflowState} />
            ) : label === 'Mockup/UI' ? (
              <MockupUiTab issueContext={issueContext} workflowState={workflowState} />
            ) : label === 'Development Ready' ? (
              <DevelopmentReadyTab issueContext={issueContext} workflowState={workflowState} />
            ) : null}
          </TabPanel>
        ))}
      </Tabs>
    </Stack>
  );
};

function RequirementEntry({ issueContext, workflowState, onWorkflowStateChange }) {
  const [customerNotes, setCustomerNotes] = useState(workflowState?.customerNotes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    setCustomerNotes(workflowState?.customerNotes || '');
  }, [workflowState?.customerNotes]);

  const issueId = issueContext?.issueId;

  async function saveNotes() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await invoke('saveCustomerNotes', { issueId, customerNotes });
      if (result?.error) throw new Error(result.error);
      onWorkflowStateChange((current) => ({ ...current, customerNotes }));
      setMessage('Customer notes saved.');
    } catch (failure) {
      setError(failure?.message || 'Unable to save customer notes.');
    } finally {
      setBusy(false);
    }
  }

  async function extractRequirement() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await invoke('saveCustomerNotes', { issueId, customerNotes });
      if (saved?.error) throw new Error(saved.error);

      const result = await invoke('extractRequirement', {
        issueId,
        issueKey: issueContext?.key,
        issueSnapshot: {
          summary: issueContext?.summary || '',
          description: issueContext?.description || ''
        },
        customerNotes
      });
      if (result?.error) throw new Error(result.error);

      const nextState = await invoke('getWorkflowState', { issueId });
      onWorkflowStateChange(nextState);
      setMessage(`Requirement saved as version ${result.versionId}.`);
    } catch (failure) {
      setError(failure?.message || 'Unable to extract the requirement.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack>
      <Heading size="small">Requirement</Heading>
      {issueContext && (
        <Text>Issue details are included automatically. Add any extra customer context below.</Text>
      )}
      <TextArea
        label="Customer notes"
        value={customerNotes}
        onChange={(event) => setCustomerNotes(event.target.value)}
        placeholder="Paste customer feedback, goals, constraints, or acceptance criteria"
      />
      {error && (
        <SectionMessage appearance="error" title="Requirement action failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {message && (
        <SectionMessage appearance="success">
          <Text>{message}</Text>
        </SectionMessage>
      )}
      <Stack>
        <Button isDisabled={!issueId || busy} onClick={saveNotes}>
          {busy ? 'Working...' : 'Save notes'}
        </Button>
        <Button appearance="primary" isDisabled={!issueId || busy} onClick={extractRequirement}>
          {busy ? 'Working...' : 'Extract requirement'}
        </Button>
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(<WorkflowModal />);
