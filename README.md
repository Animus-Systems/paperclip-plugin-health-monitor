# paperclip-plugin-health-monitor

Real-time agent health monitoring for [Paperclip](https://github.com/paperclipai/paperclip). Detects loops, ghost runs, cost anomalies, and consecutive failures across your agent fleet.

## Features

- **Loop detection** — flags agents producing 3+ identical consecutive errors as "stuck"
- **Ghost run detection** — catches runs that complete (exit 0) but produce no summary, status change, or comments
- **Cost anomaly alerts** — flags individual runs costing >3x the rolling average
- **Consecutive failure tracking** — alerts when an agent fails 3+ runs in a row
- **Dashboard widget** — agent health grid (healthy/degraded/stuck/failing) with recent alerts
- **5-minute sweep job** — periodic scan catches missed events and generates summary alerts
- **10-minute alert cooldown** — prevents alert spam per agent

## How It Works

The plugin subscribes to `agent.run.finished` and `agent.run.failed` events. For each agent, it maintains a sliding window of recent runs and tracks:
- Consecutive identical error messages (loop detection)
- Consecutive empty runs (ghost detection)
- Per-run cost vs rolling average (anomaly detection)

Alerts are posted to the Paperclip activity feed and surfaced in the dashboard widget.

## Installation

Install via the Paperclip plugin UI or symlink for local development:

```bash
# In your plugins package.json
"@animusystems/paperclip-plugin-health-monitor": "file:path/to/paperclip-plugin-health-monitor"
```

## Configuration

| Setting | Default | Description |
|---------|---------|-------------|
| `enabled` | `true` | Master toggle |
| `loopThreshold` | `3` | Identical errors before flagging as stuck |
| `ghostRunThreshold` | `3` | Empty runs before alerting |
| `costAnomalyMultiplier` | `3` | Cost spike multiplier vs 7-day average |
| `maxHistoryPerAgent` | `20` | Recent runs tracked per agent |

## Compatibility

Works alongside the **Self-Improvement** plugin. Health Monitor handles real-time alerting; Self-Improvement handles aggregate analysis and suggestion delivery.

## Development

```bash
npm install
npm run build
npm run typecheck
```

## License

MIT
