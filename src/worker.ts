import { definePlugin, startWorkerRpcHost } from "@paperclipai/plugin-sdk";
import type { PluginEvent, ScopeKey } from "@paperclipai/plugin-sdk";
import { detectHealthIssues, recordRun } from "./worker/detectors.js";
import type {
  AgentHealthState,
  CompanyHealthState,
  HealthAlert,
  HealthMonitorConfig,
  RunRecord,
} from "./worker/types.js";

const DEFAULT_CONFIG: HealthMonitorConfig = {
  enabled: true,
  loopThreshold: 3,
  ghostRunThreshold: 3,
  costAnomalyMultiplier: 3,
  maxHistoryPerAgent: 20,
};

function healthKey(companyId: string): ScopeKey {
  return { scopeKind: "company", scopeId: companyId, stateKey: "health-state" };
}

function emptyCompanyState(): CompanyHealthState {
  return { agents: {}, recentAlerts: [], lastSweepAt: "" };
}

function emptyAgentState(agentId: string, agentName: string): AgentHealthState {
  return {
    agentId,
    agentName,
    status: "healthy",
    recentRuns: [],
    consecutiveErrors: 0,
    consecutiveGhostRuns: 0,
    lastLoopError: "",
    averageCost7d: 0,
    lastAlertAt: "",
    totalRuns: 0,
    totalAlerts: 0,
  };
}

const MAX_ALERTS = 100;
const ALERT_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes between alerts per agent

const plugin = definePlugin({
  async setup(ctx) {
    const rawConfig = await ctx.config.get();
    const cfg: HealthMonitorConfig = { ...DEFAULT_CONFIG, ...(rawConfig as Partial<HealthMonitorConfig>) };

    ctx.logger.info("Health Monitor plugin starting", { loopThreshold: cfg.loopThreshold, ghostRunThreshold: cfg.ghostRunThreshold });

    // ── Helper: load + save state ────────────────────────────
    async function loadState(companyId: string): Promise<CompanyHealthState> {
      try {
        const raw = await ctx.state.get(healthKey(companyId));
        if (raw && typeof raw === "object") return raw as CompanyHealthState;
      } catch { /* fresh state */ }
      return emptyCompanyState();
    }

    async function saveState(companyId: string, state: CompanyHealthState): Promise<void> {
      await ctx.state.set(healthKey(companyId), state);
    }

    // ── Helper: emit alerts ──────────────────────────────────
    async function emitAlerts(
      companyId: string,
      alerts: HealthAlert[],
      state: CompanyHealthState,
      agentState: AgentHealthState,
    ): Promise<void> {
      // Rate limit: skip if last alert was within cooldown
      const now = Date.now();
      if (agentState.lastAlertAt) {
        const lastAlert = new Date(agentState.lastAlertAt).getTime();
        if (now - lastAlert < ALERT_COOLDOWN_MS) return;
      }

      for (const alert of alerts) {
        // Add to recent alerts ring buffer
        state.recentAlerts.unshift(alert);
        state.recentAlerts = state.recentAlerts.slice(0, MAX_ALERTS);

        // Log to activity feed
        await ctx.activity.log({
          companyId,
          message: `Health: ${alert.message}`,
          entityType: "agent",
          entityId: alert.agentId,
          metadata: { alertType: alert.type, severity: alert.severity, ...alert.details },
        });

        ctx.logger.warn("Health alert", { type: alert.type, agent: alert.agentName, severity: alert.severity });
      }

      agentState.lastAlertAt = new Date().toISOString();
      agentState.totalAlerts += alerts.length;
    }

    // ══════════════════════════════════════════════════════════
    // EVENT: agent.run.finished — process completed runs
    // ══════════════════════════════════════════════════════════

    ctx.events.on("agent.run.finished", async (event: PluginEvent) => {
      if (!cfg.enabled) return;

      const payload = event.payload as Record<string, unknown>;
      const agentId = (payload?.agentId ?? "") as string;
      const agentName = (payload?.agentName ?? "") as string;
      const runId = (payload?.runId ?? "") as string;
      const summary = (payload?.summary ?? "") as string;
      const errorMessage = (payload?.errorMessage ?? "") as string;
      const exitCode = (payload?.exitCode ?? 0) as number;
      const costUsd = (payload?.costUsd ?? 0) as number;
      const companyId = event.companyId;

      if (!agentId || !companyId) return;

      // Persist company ID for the sweep job
      await ctx.state.set({ scopeKind: "instance", stateKey: "known-company-id" }, companyId).catch(() => {});

      const state = await loadState(companyId);

      // Initialize agent state if new
      if (!state.agents[agentId]) {
        state.agents[agentId] = emptyAgentState(agentId, agentName || agentId);
      }
      const agentState = state.agents[agentId];
      if (agentName) agentState.agentName = agentName;

      // Build run record
      const run: RunRecord = {
        runId,
        timestamp: new Date().toISOString(),
        exitCode,
        summary: summary.substring(0, 500),
        errorMessage: errorMessage.substring(0, 300),
        costUsd,
        hasSummary: !!summary && summary.length > 50,
        hasStatusChange: false, // We can't easily determine this from the event payload
        hasComments: false, // Same — would need to check issue comments
      };

      // Record the run and detect issues
      recordRun(agentState, run, cfg);
      const alerts = detectHealthIssues(agentState, cfg);

      if (alerts.length > 0) {
        await emitAlerts(companyId, alerts, state, agentState);
      }

      await saveState(companyId, state);
    });

    // ══════════════════════════════════════════════════════════
    // EVENT: agent.run.failed — process failed runs
    // ══════════════════════════════════════════════════════════

    ctx.events.on("agent.run.failed", async (event: PluginEvent) => {
      if (!cfg.enabled) return;

      const payload = event.payload as Record<string, unknown>;
      const agentId = (payload?.agentId ?? "") as string;
      const agentName = (payload?.agentName ?? "") as string;
      const runId = (payload?.runId ?? "") as string;
      const errorMessage = (payload?.errorMessage ?? payload?.error ?? "") as string;
      const companyId = event.companyId;

      if (!agentId || !companyId) return;

      const state = await loadState(companyId);

      if (!state.agents[agentId]) {
        state.agents[agentId] = emptyAgentState(agentId, agentName || agentId);
      }
      const agentState = state.agents[agentId];
      if (agentName) agentState.agentName = agentName;

      const run: RunRecord = {
        runId,
        timestamp: new Date().toISOString(),
        exitCode: 1,
        summary: "",
        errorMessage: errorMessage.substring(0, 300),
        costUsd: 0,
        hasSummary: false,
        hasStatusChange: false,
        hasComments: false,
      };

      recordRun(agentState, run, cfg);
      const alerts = detectHealthIssues(agentState, cfg);

      if (alerts.length > 0) {
        await emitAlerts(companyId, alerts, state, agentState);
      }

      await saveState(companyId, state);
    });

    // ══════════════════════════════════════════════════════════
    // JOB: health-sweep — periodic summary and stale check
    // ══════════════════════════════════════════════════════════

    ctx.jobs.register("health-sweep", async () => {
      let companyId = "";
      try {
        const stored = await ctx.state.get({ scopeKind: "instance", stateKey: "known-company-id" });
        if (stored && typeof stored === "string") companyId = stored;
      } catch { /* no company yet */ }

      if (!companyId) {
        ctx.logger.debug("Health sweep: no company context yet");
        return;
      }

      const state = await loadState(companyId);
      const agentStates = Object.values(state.agents);

      const stuck = agentStates.filter((a) => a.status === "stuck");
      const degraded = agentStates.filter((a) => a.status === "degraded");
      const failing = agentStates.filter((a) => a.status === "failing");
      const healthy = agentStates.filter((a) => a.status === "healthy");

      state.lastSweepAt = new Date().toISOString();
      await saveState(companyId, state);

      if (stuck.length > 0 || failing.length > 0) {
        await ctx.activity.log({
          companyId,
          message: `Health sweep: ${healthy.length} healthy, ${degraded.length} degraded, ${failing.length} failing, ${stuck.length} stuck`,
          metadata: {
            stuck: stuck.map((a) => a.agentName),
            failing: failing.map((a) => a.agentName),
            degraded: degraded.map((a) => a.agentName),
          },
        });
      }

      ctx.logger.info("Health sweep complete", {
        healthy: healthy.length,
        degraded: degraded.length,
        failing: failing.length,
        stuck: stuck.length,
      });
    });

    // ══════════════════════════════════════════════════════════
    // DATA HANDLERS — expose to UI
    // ══════════════════════════════════════════════════════════

    /** Full health state for dashboard widget. */
    ctx.data.register("health:overview", async (params: Record<string, unknown>) => {
      const companyId = params.companyId as string;
      if (!companyId) return emptyCompanyState();
      return loadState(companyId);
    });

    /** Recent alerts only. */
    ctx.data.register("health:alerts", async (params: Record<string, unknown>) => {
      const companyId = params.companyId as string;
      if (!companyId) return [];
      const state = await loadState(companyId);
      return state.recentAlerts;
    });

    /** Single agent health detail. */
    ctx.data.register("health:agent", async (params: Record<string, unknown>) => {
      const companyId = params.companyId as string;
      const agentId = params.entityId as string;
      if (!companyId || !agentId) return null;
      const state = await loadState(companyId);
      return state.agents[agentId] ?? null;
    });

    // ══════════════════════════════════════════════════════════
    // ACTION HANDLERS — manual interventions
    // ══════════════════════════════════════════════════════════

    /** Reset an agent's health state (clear alerts, mark healthy). */
    ctx.actions.register("health:reset-agent", async (params: Record<string, unknown>) => {
      const companyId = params.companyId as string;
      const agentId = params.agentId as string;
      if (!companyId || !agentId) return { ok: false, error: "Missing companyId or agentId" };

      const state = await loadState(companyId);
      if (state.agents[agentId]) {
        state.agents[agentId].status = "healthy";
        state.agents[agentId].consecutiveErrors = 0;
        state.agents[agentId].consecutiveGhostRuns = 0;
        state.agents[agentId].lastLoopError = "";
        await saveState(companyId, state);
      }
      return { ok: true };
    });
  },

  async onHealth() {
    return {
      status: "ok",
      message: "Health Monitor running",
    };
  },
});

export default plugin;
startWorkerRpcHost({ plugin });
