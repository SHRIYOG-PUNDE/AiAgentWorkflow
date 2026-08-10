const { gqlAdmin } = require('../_lib/hasuraClient');

// Hasura Event Trigger payload shape:
// { event: { op, data: { new, old } }, table: { schema, name }, trigger: { name } }
module.exports = async (req, res) => {
  try {
    const { event } = req.body;
    const row = event?.data?.new;
    if (!row) return res.status(200).json({ skipped: true });

    const data = await gqlAdmin(
      `query ($id: uuid!) {
        step_runs_by_pk(id: $id) {
          id
          status
          output
          workflow_step { type config }
        }
      }`,
      { id: row.id }
    );
    const stepRun = data.step_runs_by_pk;

    // Only 'notify' steps actually cause an alert; every other step type's
    // insert/update on this table is a harmless no-op here. Hasura event
    // triggers can't filter on a joined table's column, so this check has
    // to live in the handler.
    if (!stepRun || stepRun.workflow_step.type !== 'notify') {
      return res.status(200).json({ skipped: true });
    }
    // Only fire once the step actually has a result to report, not on the
    // initial 'pending'/'running' inserts for the same row.
    if (!['succeeded', 'failed'].includes(stepRun.status)) {
      return res.status(200).json({ skipped: true, reason: 'not yet finished' });
    }

    const message = stepRun.workflow_step.config?.message || 'Workflow step completed';
    const webhookUrl = process.env.SLACK_WEBHOOK_URL;

    if (webhookUrl) {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: `[AI Agent Workflow Builder] ${message} (status: ${stepRun.status})` }),
      });
    } else {
      // Disclosed stub: no SLACK_WEBHOOK_URL configured, log instead of
      // failing the trigger.
      console.log(`[notify stub] ${message} (status: ${stepRun.status})`);
    }

    return res.status(200).json({ notified: true });
  } catch (err) {
    console.error('notifyDispatch error:', err);
    // Event triggers retry on non-2xx, which is desirable here (transient
    // Slack outages etc.) — the retry_conf in metadata governs how many times.
    return res.status(500).json({ message: err.message });
  }
};
