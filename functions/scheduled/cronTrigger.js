const parser = require('cron-parser');
const { gqlAdmin } = require('../_lib/hasuraClient');
const { triggerWorkflowRun } = require('../_lib/engine');

// Registered in nhost's config as a scheduled function running every minute
// (see nhost/config.yaml). For each active `scheduled` trigger, checks
// whether its cron expression's most recent scheduled fire time falls
// within the last minute, and if so starts a run — same "no human caller"
// reasoning as the db_event trigger.
module.exports = async (req, res) => {
  try {
    const data = await gqlAdmin(
      `query {
        workflow_triggers(where: { type: { _eq: scheduled }, is_active: { _eq: true } }) {
          id
          workflow_id
          config
        }
      }`
    );

    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);
    const started = [];

    for (const trigger of data.workflow_triggers) {
      const cronExpr = trigger.config?.cron;
      if (!cronExpr) continue;

      try {
        const interval = parser.parseExpression(cronExpr, { currentDate: now });
        const prev = interval.prev().toDate();
        if (prev >= oneMinuteAgo && prev <= now) {
          const result = await triggerWorkflowRun({
            workflowId: trigger.workflow_id,
            callerUserId: null,
            triggeredByType: 'scheduled',
          });
          started.push({ trigger_id: trigger.id, ...result });
        }
      } catch (cronErr) {
        console.error(`Bad cron expression on trigger ${trigger.id}:`, cronErr.message);
      }
    }

    return res.status(200).json({ checked: data.workflow_triggers.length, started });
  } catch (err) {
    console.error('cronTrigger error:', err);
    return res.status(500).json({ message: err.message });
  }
};
