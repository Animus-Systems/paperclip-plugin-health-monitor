import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";

const manifest: PaperclipPluginManifestV1 = {
  id: "animusystems.health-monitor",
  apiVersion: 1,
  version: "0.1.0",
  displayName: "Health Monitor",
  description:
    "Real-time agent health monitoring — detects loops, ghost runs, cost anomalies, and consecutive failures.",
  author: "Animus Systems",
  categories: ["automation"],

  capabilities: [
    "events.subscribe",
    "plugin.state.read",
    "plugin.state.write",
    "agents.read",
    "issues.read",
    "activity.log.write",
    "jobs.schedule",
    "ui.dashboardWidget.register",
  ],

  instanceConfigSchema: {
    type: "object",
    properties: {
      enabled: {
        type: "boolean",
        title: "Enable Health Monitoring",
        default: true,
      },
      loopThreshold: {
        type: "number",
        title: "Loop Detection Threshold",
        description: "Number of identical consecutive errors before flagging as stuck",
        default: 3,
      },
      ghostRunThreshold: {
        type: "number",
        title: "Ghost Run Threshold",
        description: "Number of consecutive empty runs before alerting",
        default: 3,
      },
      costAnomalyMultiplier: {
        type: "number",
        title: "Cost Anomaly Multiplier",
        description: "Flag runs costing more than N times the 7-day average",
        default: 3,
      },
      maxHistoryPerAgent: {
        type: "number",
        title: "Max History Per Agent",
        description: "Number of recent runs to track per agent",
        default: 20,
      },
    },
  },

  entrypoints: {
    worker: "./dist/worker.js",
    ui: "./dist/ui",
  },

  jobs: [
    {
      jobKey: "health-sweep",
      displayName: "Health Sweep",
      description: "Periodic scan of agent health states — catches missed events and generates summary alerts.",
      schedule: "*/5 * * * *",
    },
  ],

  ui: {
    slots: [
      {
        type: "dashboardWidget",
        id: "health-monitor-status",
        displayName: "Agent Health",
        exportName: "HealthMonitorWidget",
      },
    ],
  },
};

export default manifest;
