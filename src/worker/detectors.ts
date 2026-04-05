import type { AgentHealthState, HealthAlert, HealthMonitorConfig, RunRecord } from "./types.js";

/**
 * Run all health detectors against an agent's state after a new run is recorded.
 * Returns any new alerts that should be emitted.
 */
export function detectHealthIssues(
  state: AgentHealthState,
  config: HealthMonitorConfig,
): HealthAlert[] {
  const alerts: HealthAlert[] = [];
  const now = new Date().toISOString();

  // ── Loop detection ─────────────────────────────────────────
  // Check if the last N runs all produced the same error message
  if (state.consecutiveErrors >= config.loopThreshold && state.lastLoopError) {
    state.status = "stuck";
    alerts.push({
      id: `loop-${state.agentId}-${Date.now()}`,
      agentId: state.agentId,
      agentName: state.agentName,
      type: "loop_detected",
      message: `${state.agentName} is stuck in a loop — ${state.consecutiveErrors} consecutive identical errors: "${state.lastLoopError.substring(0, 120)}"`,
      timestamp: now,
      severity: "critical",
      details: { consecutiveErrors: state.consecutiveErrors, error: state.lastLoopError },
    });
  }

  // ── Ghost run detection ────────────────────────────────────
  // Runs that complete successfully but produce no observable output
  if (state.consecutiveGhostRuns >= config.ghostRunThreshold) {
    state.status = state.status === "stuck" ? "stuck" : "degraded";
    alerts.push({
      id: `ghost-${state.agentId}-${Date.now()}`,
      agentId: state.agentId,
      agentName: state.agentName,
      type: "ghost_runs",
      message: `${state.agentName} has had ${state.consecutiveGhostRuns} consecutive ghost runs (completed with no summary, status change, or comments)`,
      timestamp: now,
      severity: "warning",
      details: { consecutiveGhostRuns: state.consecutiveGhostRuns },
    });
  }

  // ── Cost anomaly detection ─────────────────────────────────
  // Compare latest run cost against rolling average
  if (state.recentRuns.length > 0 && state.averageCost7d > 0) {
    const latestRun = state.recentRuns[0];
    if (latestRun.costUsd > state.averageCost7d * config.costAnomalyMultiplier) {
      alerts.push({
        id: `cost-${state.agentId}-${Date.now()}`,
        agentId: state.agentId,
        agentName: state.agentName,
        type: "cost_anomaly",
        message: `${state.agentName} run cost $${latestRun.costUsd.toFixed(4)} — ${(latestRun.costUsd / state.averageCost7d).toFixed(1)}x the 7-day average ($${state.averageCost7d.toFixed(4)})`,
        timestamp: now,
        severity: "warning",
        details: { runCost: latestRun.costUsd, averageCost: state.averageCost7d },
      });
    }
  }

  // ── Consecutive failure detection ──────────────────────────
  // Different from loop detection: any errors, not necessarily identical
  const recentFailures = state.recentRuns.filter((r) => r.exitCode !== 0);
  if (recentFailures.length >= 3 && state.recentRuns.length >= 3) {
    // Check if the last 3 runs all failed
    const last3 = state.recentRuns.slice(0, 3);
    if (last3.every((r) => r.exitCode !== 0)) {
      state.status = "failing";
      alerts.push({
        id: `fail-${state.agentId}-${Date.now()}`,
        agentId: state.agentId,
        agentName: state.agentName,
        type: "consecutive_failures",
        message: `${state.agentName} has failed ${last3.length} consecutive runs`,
        timestamp: now,
        severity: "critical",
        details: { recentErrors: last3.map((r) => r.errorMessage).filter(Boolean) },
      });
    }
  }

  // ── Reset status if healthy ────────────────────────────────
  if (
    alerts.length === 0 &&
    state.consecutiveErrors === 0 &&
    state.consecutiveGhostRuns === 0
  ) {
    state.status = "healthy";
  }

  return alerts;
}

/**
 * Update an agent's health state after a new run completes.
 * Tracks consecutive errors, ghost runs, and rolling cost average.
 */
export function recordRun(
  state: AgentHealthState,
  run: RunRecord,
  config: HealthMonitorConfig,
): void {
  // Add to recent runs (newest first)
  state.recentRuns.unshift(run);
  state.recentRuns = state.recentRuns.slice(0, config.maxHistoryPerAgent);
  state.totalRuns++;

  // ── Track consecutive identical errors ─────────────────────
  if (run.exitCode !== 0 && run.errorMessage) {
    const normalizedError = run.errorMessage.trim().substring(0, 200);
    if (normalizedError === state.lastLoopError) {
      state.consecutiveErrors++;
    } else {
      state.consecutiveErrors = 1;
      state.lastLoopError = normalizedError;
    }
  } else if (run.exitCode === 0) {
    state.consecutiveErrors = 0;
    state.lastLoopError = "";
  }

  // ── Track ghost runs ───────────────────────────────────────
  // A ghost run: exit 0, but no summary, no status change, no comments
  if (run.exitCode === 0 && !run.hasSummary && !run.hasStatusChange && !run.hasComments) {
    state.consecutiveGhostRuns++;
  } else {
    state.consecutiveGhostRuns = 0;
  }

  // ── Update rolling cost average ────────────────────────────
  // Simple: average of all runs with cost > 0 in recent history
  const runsWithCost = state.recentRuns.filter((r) => r.costUsd > 0);
  if (runsWithCost.length > 0) {
    state.averageCost7d =
      runsWithCost.reduce((sum, r) => sum + r.costUsd, 0) / runsWithCost.length;
  }
}
