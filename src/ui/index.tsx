import React from "react";
import { usePluginData, useHostContext } from "@paperclipai/plugin-sdk/ui";

interface AgentHealth {
  agentId: string;
  agentName: string;
  status: "healthy" | "degraded" | "stuck" | "failing";
  consecutiveErrors: number;
  consecutiveGhostRuns: number;
  totalRuns: number;
  totalAlerts: number;
  averageCost7d: number;
}

interface HealthAlert {
  id: string;
  agentId: string;
  agentName: string;
  type: string;
  message: string;
  timestamp: string;
  severity: "warning" | "critical";
}

interface CompanyHealth {
  agents: Record<string, AgentHealth>;
  recentAlerts: HealthAlert[];
  lastSweepAt: string;
}

const muted: React.CSSProperties = {
  color: "rgba(255,255,255,0.45)",
  fontSize: "0.8rem",
};

const STATUS_COLORS: Record<string, string> = {
  healthy: "rgb(34,197,94)",
  degraded: "rgb(250,204,21)",
  stuck: "rgb(239,68,68)",
  failing: "rgb(249,115,22)",
};

function timeAgo(iso: string): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function HealthMonitorWidget() {
  const context = useHostContext();
  const { data } = usePluginData<CompanyHealth>("health:overview", {
    companyId: context.companyId,
  });

  const state = data ?? { agents: {}, recentAlerts: [], lastSweepAt: "" };
  const agents = Object.values(state.agents);
  const counts = {
    healthy: agents.filter((a) => a.status === "healthy").length,
    degraded: agents.filter((a) => a.status === "degraded").length,
    stuck: agents.filter((a) => a.status === "stuck").length,
    failing: agents.filter((a) => a.status === "failing").length,
  };
  const unhealthy = agents.filter((a) => a.status !== "healthy").sort((a, b) => {
    const order = { stuck: 0, failing: 1, degraded: 2, healthy: 3 };
    return (order[a.status] ?? 3) - (order[b.status] ?? 3);
  });

  return (
    <div style={{ padding: "1rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      {/* Status summary */}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {(["healthy", "degraded", "failing", "stuck"] as const).map((status) => (
          counts[status] > 0 ? (
            <div key={status} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{
                display: "inline-block", width: 8, height: 8, borderRadius: "50%",
                background: STATUS_COLORS[status],
              }} />
              <span style={{ fontSize: "0.8rem", color: "rgba(255,255,255,0.7)" }}>
                {counts[status]} {status}
              </span>
            </div>
          ) : null
        ))}
        {agents.length === 0 && (
          <span style={{ ...muted, fontStyle: "italic" }}>No agent data yet</span>
        )}
      </div>

      {/* Unhealthy agents */}
      {unhealthy.length > 0 && (
        <div>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "rgba(255,255,255,0.5)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>
            Attention Required
          </div>
          {unhealthy.slice(0, 8).map((a) => (
            <div key={a.agentId} style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "4px 0", fontSize: "0.8rem",
              borderBottom: "1px solid rgba(255,255,255,0.04)",
            }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{
                  display: "inline-block", width: 6, height: 6, borderRadius: "50%",
                  background: STATUS_COLORS[a.status],
                }} />
                <span style={{ color: "rgba(255,255,255,0.8)" }}>{a.agentName}</span>
                <span style={{
                  display: "inline-block", padding: "1px 5px", borderRadius: 3,
                  fontSize: "0.7rem", fontWeight: 500,
                  background: a.status === "stuck" ? "rgba(239,68,68,0.15)" : a.status === "failing" ? "rgba(249,115,22,0.15)" : "rgba(250,204,21,0.15)",
                  color: STATUS_COLORS[a.status],
                }}>
                  {a.status}
                </span>
              </span>
              <span style={muted}>
                {a.consecutiveErrors > 0 ? `${a.consecutiveErrors} errors` : `${a.consecutiveGhostRuns} ghost`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Recent alerts */}
      {state.recentAlerts.length > 0 ? (
        <div>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "rgba(255,255,255,0.5)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>
            Recent Alerts
          </div>
          {state.recentAlerts.slice(0, 5).map((alert) => (
            <div key={alert.id} style={{
              padding: "4px 0", fontSize: "0.78rem",
              borderBottom: "1px solid rgba(255,255,255,0.04)",
              color: alert.severity === "critical" ? "rgb(252,165,165)" : "rgb(253,224,71)",
            }}>
              <div>{alert.message.substring(0, 120)}</div>
              <div style={muted}>{timeAgo(alert.timestamp)}</div>
            </div>
          ))}
        </div>
      ) : agents.length > 0 ? (
        <div style={{ ...muted, fontStyle: "italic" }}>
          All {agents.length} tracked agents are healthy. No alerts.
        </div>
      ) : null}

      {/* Last sweep */}
      {state.lastSweepAt && (
        <div style={{ ...muted, fontSize: "0.7rem" }}>
          Last sweep: {timeAgo(state.lastSweepAt)}
        </div>
      )}
    </div>
  );
}
