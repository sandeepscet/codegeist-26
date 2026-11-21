export function mergeIssueContext(platformContext, issueFields) {
  const issue = platformContext?.extension?.issue || {};
  const project = platformContext?.extension?.project || {};
  const fields = issueFields?.fields || issueFields || {};

  return {
    issueId: issue.id || platformContext?.issue?.id || null,
    key: issue.key || platformContext?.issue?.key || null,
    project: {
      id: issue.projectId || project.id || null,
      key: project.key || issue.projectKey || null
    },
    summary: fields.summary || '',
    description: typeof fields.description === 'string'
      ? fields.description
      : fields.description?.content
        ? 'ADF'
        : '',
    status: fields.status?.name || ''
  };
}
