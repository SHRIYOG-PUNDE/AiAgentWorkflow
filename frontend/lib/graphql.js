import { gql } from '@apollo/client';

// My orgs + role in each (drives the org switcher and role-gated UI)
export const MY_MEMBERSHIPS = gql`
  query MyMemberships {
    org_members(order_by: { created_at: asc }) {
      id
      role
      organization {
        id
        name
        quota_limit
        quota_used
        usage {
          runs_this_month
          avg_run_duration_seconds
        }
      }
    }
  }
`;

// "A query returning an org's workflows with their steps, triggers, and
// most recent run status"
export const ORG_WORKFLOWS = gql`
  query OrgWorkflows($orgId: uuid!) {
    workflows(where: { org_id: { _eq: $orgId } }, order_by: { created_at: desc }) {
      id
      name
      description
      steps(order_by: { step_order: asc }) {
        id
        step_order
        type
        name
        config
      }
      triggers {
        id
        type
        config
        is_active
      }
      runs(order_by: { started_at: desc }, limit: 1) {
        id
        status
        started_at
        completed_at
      }
    }
  }
`;

export const WORKFLOW_DETAIL = gql`
  query WorkflowDetail($id: uuid!) {
    workflows_by_pk(id: $id) {
      id
      name
      description
      org_id
      steps(order_by: { step_order: asc }) {
        id
        step_order
        type
        name
        config
      }
      triggers {
        id
        type
        config
        is_active
      }
    }
  }
`;

// "A mutation to create/edit a workflow, its steps, and its triggers"
export const CREATE_WORKFLOW = gql`
  mutation CreateWorkflow($orgId: uuid!, $name: String!, $description: String) {
    insert_workflows_one(object: { org_id: $orgId, name: $name, description: $description }) {
      id
      name
    }
  }
`;

export const UPDATE_WORKFLOW = gql`
  mutation UpdateWorkflow($id: uuid!, $name: String!, $description: String) {
    update_workflows_by_pk(pk_columns: { id: $id }, _set: { name: $name, description: $description }) {
      id
    }
  }
`;

export const ADD_STEP = gql`
  mutation AddStep($workflowId: uuid!, $stepOrder: Int!, $type: step_type!, $name: String, $config: jsonb!) {
    insert_workflow_steps_one(
      object: { workflow_id: $workflowId, step_order: $stepOrder, type: $type, name: $name, config: $config }
    ) {
      id
    }
  }
`;

export const UPDATE_STEP = gql`
  mutation UpdateStep($id: uuid!, $stepOrder: Int!, $name: String, $config: jsonb!) {
    update_workflow_steps_by_pk(pk_columns: { id: $id }, _set: { step_order: $stepOrder, name: $name, config: $config }) {
      id
    }
  }
`;

export const DELETE_STEP = gql`
  mutation DeleteStep($id: uuid!) {
    delete_workflow_steps_by_pk(id: $id) {
      id
    }
  }
`;

export const ADD_TRIGGER = gql`
  mutation AddTrigger($workflowId: uuid!, $type: trigger_type!, $config: jsonb!) {
    insert_workflow_triggers_one(object: { workflow_id: $workflowId, type: $type, config: $config }) {
      id
    }
  }
`;

export const DELETE_TRIGGER = gql`
  mutation DeleteTrigger($id: uuid!) {
    delete_workflow_triggers_by_pk(id: $id) {
      id
    }
  }
`;

// The core Action call — starts a run. Layer 2 checks (owner/editor + quota)
// happen server-side inside the Action handler, not here.
export const TRIGGER_WORKFLOW_RUN = gql`
  mutation TriggerWorkflowRun($workflowId: uuid!) {
    triggerWorkflowRun(workflow_id: $workflowId) {
      run_id
      status
    }
  }
`;

// "A mutation to approve a paused approval_gate step"
export const APPROVE_STEP = gql`
  mutation ApproveStep($stepRunId: uuid!) {
    approveStep(step_run_id: $stepRunId) {
      step_run_id
      step_run_status
      workflow_run_status
    }
  }
`;

export const WORKFLOW_RUN_STATUS = gql`
  query WorkflowRunStatus($id: uuid!) {
    workflow_runs_by_pk(id: $id) {
      id
      status
      started_at
      completed_at
      error
    }
  }
`;

// "A subscription on step_runs (filtered to a workflow_run_id) for live
// step-by-step progress, including a paused/awaiting-approval state"
export const STEP_RUNS_SUBSCRIPTION = gql`
  subscription StepRunsForRun($runId: uuid!) {
    step_runs(where: { workflow_run_id: { _eq: $runId } }, order_by: { workflow_step: { step_order: asc } }) {
      id
      status
      input
      output
      error
      attempt_count
      approved_by
      approved_at
      started_at
      finished_at
      workflow_step {
        step_order
        type
        name
      }
    }
  }
`;

export const WORKFLOW_RUN_SUBSCRIPTION = gql`
  subscription WorkflowRunStatusLive($id: uuid!) {
    workflow_runs_by_pk(id: $id) {
      id
      status
      error
      completed_at
    }
  }
`;
