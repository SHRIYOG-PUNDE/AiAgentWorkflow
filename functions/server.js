// Local dev / docker-compose runtime for the function handlers. The nhost
// CLI (`nhost up`) runs these files directly as serverless functions and
// doesn't need this file at all — it's only here so the project also works
// against a plain docker-compose (Postgres + Hasura) stack without the CLI.
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

app.post('/actions/triggerWorkflowRun', require('./actions/triggerWorkflowRun'));
app.post('/actions/approveStep', require('./actions/approveStep'));
app.post('/events/notifyDispatch', require('./events/notifyDispatch'));
app.post('/events/watchedEventInsert', require('./events/watchedEventInsert'));
app.post('/scheduled/cronTrigger', require('./scheduled/cronTrigger'));

app.get('/health', (req, res) => res.json({ ok: true }));

const port = process.env.PORT || 4000;
app.listen(port, () => {
  console.log(`Functions server listening on :${port}`);

  if (process.env.RUN_LOCAL_SCHEDULER === 'true') {
    // Minimal in-process stand-in for nhost's managed cron scheduler:
    // hits the same handler every 60s, exactly like the real schedule does.
    setInterval(() => {
      const handler = require('./scheduled/cronTrigger');
      handler(
        { body: {} },
        { status: () => ({ json: (b) => console.log('[scheduler]', JSON.stringify(b)) }) }
      );
    }, 60 * 1000);
    console.log('Local scheduler enabled: checking scheduled triggers every 60s');
  }
});
