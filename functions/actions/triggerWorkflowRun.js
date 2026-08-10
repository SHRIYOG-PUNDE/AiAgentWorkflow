const { triggerWorkflowRun, HandlerError } = require('../_lib/engine');

// nhost Functions use an Express-style (req, res) signature. Hasura Actions
// POST a body shaped like:
// { action: { name }, input: { workflow_id }, session_variables: { 'x-hasura-user-id': ... }, request_query }
module.exports = async (req, res) => {
  try {
    const { input, session_variables } = req.body;
    const workflowId = input?.workflow_id;
    const callerUserId = session_variables?.['x-hasura-user-id'] || null;

    if (!workflowId) {
      return res.status(400).json({ message: 'workflow_id is required' });
    }

    const result = await triggerWorkflowRun({
      workflowId,
      callerUserId,
      triggeredByType: 'manual',
    });

    return res.status(200).json(result);
  } catch (err) {
    const code = err instanceof HandlerError ? err.code : 500;
    console.error('triggerWorkflowRun error:', err);
    return res.status(code >= 400 && code < 600 ? code : 500).json({
      message: err.message || 'Internal error',
    });
  }
};
