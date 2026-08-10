const { triggerWorkflowRun } = require('../_lib/engine');

// Fires whenever a row is inserted into watched_events. This is the
// "Database event trigger" from the assignment: a row change in a watched
// table auto-starts a run, with no button click and no human caller — so we
// pass callerUserId: null and rely on the fact that the row itself was only
// insertable by an owner/editor of that org (see Layer 1 permission on
// watched_events), which is the authorization for this path.
module.exports = async (req, res) => {
  try {
    const { event } = req.body;
    const row = event?.data?.new;
    if (!row) return res.status(200).json({ skipped: true });

    const result = await triggerWorkflowRun({
      workflowId: row.workflow_id,
      callerUserId: null,
      triggeredByType: 'db_event',
    });

    return res.status(200).json(result);
  } catch (err) {
    console.error('watchedEventInsert error:', err);
    return res.status(500).json({ message: err.message });
  }
};
