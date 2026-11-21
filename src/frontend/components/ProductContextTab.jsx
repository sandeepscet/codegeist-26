import React, { useState } from 'react';
import { Button, Heading, SectionMessage, Stack, Text, TextArea } from '@forge/react';
import { invoke } from '@forge/bridge';

export const ProductContextTab = ({ issueContext, workflowState }) => {
  const issueId = issueContext?.issueId;
  const [jql, setJql] = useState(issueContext?.key ? `text ~ "${issueContext.key}"` : '');
  const [cql, setCql] = useState('');
  const [evidence, setEvidence] = useState(workflowState?.selectedEvidence || []);
  const [recommendation, setRecommendation] = useState(workflowState?.recommendation || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function searchJira() {
    setBusy(true); setError(null);
    try {
      const result = await invoke('searchProductContext', { issueId, jql, issueKey: issueContext?.key });
      if (result.error) throw new Error(result.error);
      setEvidence((current) => [...current, ...result.issues.map((issue) => ({ ...issue, source: 'jira' }))]);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  async function searchConfluence() {
    setBusy(true); setError(null);
    try {
      const result = await invoke('searchConfluenceEvidence', { cql });
      setEvidence((current) => [...current, ...result.pages.map((page) => ({ ...page, source: 'confluence' }))]);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  async function saveEvidence() {
    setBusy(true); setError(null);
    try {
      const result = await invoke('saveEvidence', { issueId, evidence });
      if (result.error) throw new Error(result.error);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  async function recommend() {
    setBusy(true); setError(null);
    try {
      await saveEvidence();
      const result = await invoke('recommendApproach', {
        issueId,
        requirementContent: { summary: workflowState?.customerNotes || '' },
        evidence
      });
      if (result.error) throw new Error(result.error);
      setRecommendation(result.recommendation);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  return (
    <Stack>
      <Heading size="medium">Product Context</Heading>
      <TextArea label="Jira JQL" value={jql} onChange={(event) => setJql(event.target.value)} />
      <Button isDisabled={busy || !issueId} onClick={searchJira}>Search Jira</Button>
      <TextArea label="Confluence CQL (optional)" value={cql} onChange={(event) => setCql(event.target.value)} />
      <Button isDisabled={busy} onClick={searchConfluence}>Search Confluence</Button>
      {evidence.length > 0 && (
        <Stack>
          <Heading size="small">Evidence</Heading>
          {evidence.map((item, index) => (
            <Text key={`${item.key || item.title || 'evidence'}-${index}`}>
              {item.source === 'confluence' ? item.title : item.key + ' — ' + item.summary}
            </Text>
          ))}
        </Stack>
      )}
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {recommendation && (
        <SectionMessage appearance="info">
          <Text>{recommendation.recommendation}: {recommendation.rationale}</Text>
        </SectionMessage>
      )}
      <Stack>
        <Button isDisabled={busy || !issueId} onClick={saveEvidence}>Save Evidence</Button>
        <Button appearance="primary" isDisabled={busy || !issueId} onClick={recommend}>Recommend Approach</Button>
      </Stack>
    </Stack>
  );
};
