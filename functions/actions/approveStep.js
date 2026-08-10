const { approveStep, HandlerError } = require('../_lib/engine');

module.exports = async (req, res) => {
  try {
    const { input, session_variables } = req.body;
    const stepRunId = input?.step_run_id;
    const callerUserId = session_variables?.['x-hasura-user-id'] || null;

    if (!stepRunId) {
      return res.status(400).json({ message: 'step_run_id is required' });
    }

    const result = await approveStep({ stepRunId, callerUserId });
    return res.status(200).json(result);
  } catch (err) {
    const code = err instanceof HandlerError ? err.code : 500;
    console.error('approveStep error:', err);
    return res.status(code >= 400 && code < 600 ? code : 500).json({
      message: err.message || 'Internal error',
    });
  }
};
