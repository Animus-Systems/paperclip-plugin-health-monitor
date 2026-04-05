/** Health status for a single agent. */
export type HealthStatus = "healthy" | "degraded" | "stuck" | "failing";

/** A record of a single agent run for health tracking. */
export interface RunRecord {
  runId: string;
  timestamp: string;
  exitCode: number;
  summary: string;
  errorMessage: string;
  costUsd: number;
  hasSummary: boolean;
  hasStatusChange: boolean;
  hasComments: boolean;
}

/** Per-agent health state tracked in plugin state. */
export interface AgentHealthState {
  agentId: string;
  agentName: string;
  status: HealthStatus;
  recentRuns: RunRecord[];
  consecutiveErrors: number;
  consecutiveGhostRuns: number;
  lastLoopError: string;
  averageCost7d: number;
  lastAlertAt: string;
  totalRuns: number;
  totalAlerts: number;
}

/** Company-level health state. */
export interface CompanyHealthState {
  agents: Record<string, AgentHealthState>;
  recentAlerts: HealthAlert[];
  lastSweepAt: string;
}

/** A health alert record. */
export interface HealthAlert {
  id: string;
  agentId: string;
  agentName: string;
  type: "loop_detected" | "ghost_runs" | "cost_anomaly" | "consecutive_failures";
  message: string;
  timestamp: string;
  severity: "warning" | "critical";
  details?: Record<string, unknown>;
}

/** Plugin configuration. */
export interface HealthMonitorConfig {
  enabled: boolean;
  loopThreshold: number;
  ghostRunThreshold: number;
  costAnomalyMultiplier: number;
  maxHistoryPerAgent: number;
}
