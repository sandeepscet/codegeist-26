import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Heading,
  ProgressTracker,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  useProductContext
} from '@forge/react';
import { invoke } from '@forge/bridge';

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

  useEffect(() => {
    if (!context) return;
    invoke('getIssueContext', { platformContext: context })
      .then(setIssueContext)
      .catch(() => setIssueContext(null));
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
            <Stack>
              <Heading size="small">{label}</Heading>
              <Text>{label} workflow content</Text>
            </Stack>
          </TabPanel>
        ))}
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(<WorkflowModal />);
