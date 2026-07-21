# Operations playbook

When an event processor falls behind, first check queue depth and consumer lag.
Scale consumers only after confirming that downstream storage remains healthy.
For elevated latency, capture a representative trace, identify the slowest span,
and compare it against the service's prior deployment. Do not treat synthetic
load-test timing as production evidence.

Customer support requests are classified by account state, shipping stage, and
incident severity. Escalate authentication lockouts immediately. Warehouse
availability issues require inventory reconciliation. Search relevance feedback
is batched for weekly review by the discovery team.
