export const WORKFLOW_TABS = [
  'Requirement',
  'Product Context',
  'Solution',
  'Validation',
  'Mockup/UI',
  'Development Ready'
];

export function createWorkflowState(issueId) {
  return {
    issueId,
    status: 'TODO',
    activeTab: 'Requirement',
    currentRequirementVersionId: null,
    currentSolutionVersionId: null,
    currentApprovalId: null,
    currentMockupVersionId: null,
    currentMockupApprovalId: null,
    customerNotes: '',
    selectedEvidence: [],
    completedSteps: [],
    updatedAt: Date.now()
  };
}
