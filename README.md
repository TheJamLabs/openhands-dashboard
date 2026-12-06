# agent-status

A read-only Agent Canvas App (Canvas Extension) that shows, at a glance, which
agents need your attention: a global summary bar with six bucket counts
(Needs you · Stalled · Working · Idle · Resolved · Other) plus per-project
cards with agent tables — deep-linked conversation titles, state badges, raw
execution status, and time since last activity. All data comes from the local
agent-server API via polling; the app performs no mutations. Install and enable
instructions for your own Agent Canvas box live in this README once the app
package lands (see `.agents/requirements.md` R-11).