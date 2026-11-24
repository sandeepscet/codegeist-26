import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  SectionMessage,
  Stack,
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
  const [activeTab, setActiveTab] = useState(TAB_NAMES[0]);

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

  async function refreshWorkflowState() {
    const issueId = issueContext?.issueId;
    if (!issueId) return;
    const nextState = await invoke('getWorkflowState', { issueId });
    setWorkflowState(nextState);
  }

  const activeTabIndex = TAB_NAMES.indexOf(activeTab);
  const stepContent = activeTab === 'Requirement' ? (
    <RequirementEntry
      issueContext={issueContext}
      workflowState={workflowState}
      onWorkflowStateChange={setWorkflowState}
      onContinue={() => setActiveTab('Product Context')}
    />
  ) : activeTab === 'Product Context' ? (
    <ProductContextTab issueContext={issueContext} workflowState={workflowState} />
  ) : activeTab === 'Solution' ? (
    <SolutionTab
      issueContext={issueContext}
      workflowState={workflowState}
      refreshWorkflowState={refreshWorkflowState}
    />
  ) : activeTab === 'Validation' ? (
    <ValidationTab
      issueContext={issueContext}
      workflowState={workflowState}
      refreshWorkflowState={refreshWorkflowState}
    />
  ) : activeTab === 'Mockup/UI' ? (
    <MockupUiTab
      issueContext={issueContext}
      workflowState={workflowState}
      refreshWorkflowState={refreshWorkflowState}
      onContinue={() => setActiveTab('Development Ready')}
    />
  ) : (
    <DevelopmentReadyTab issueContext={issueContext} workflowState={workflowState} />
  );

  return (
    <Stack>
      {issueContext && (
        <Text>{issueContext.key} — {issueContext.summary} ({issueContext.status})</Text>
      )}
      <Text>Step {activeTabIndex + 1} of {TAB_NAMES.length}</Text>
      <Inline>
        {TAB_NAMES.map((label) => (
          <Button
            key={label}
            appearance={label === activeTab ? 'primary' : 'default'}
            onClick={() => setActiveTab(label)}
          >
            {label}
          </Button>
        ))}
      </Inline>
      {stepContent}
    </Stack>
  );
};

function RequirementEntry({ issueContext, workflowState, onWorkflowStateChange, onContinue }) {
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
      onContinue();
    } catch (failure) {
      setError(failure?.message || 'Unable to extract the requirement.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack>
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
