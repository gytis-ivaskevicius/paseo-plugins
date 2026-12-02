# Cron jobs

All your recurring work in one Paseo sidebar row: shell commands, scheduled
agent prompts, and a live dashboard for the machine and the agents.

## What's inside

### Jobs

One list for everything that runs on a schedule.

- Shell commands with a five-field cron expression or a fixed interval.
- Agent schedules with a prompt, provider, working directory and cadence.
- Next run, recent runs, and a live log tail for shell jobs.
- Run now, stop a running job, enable or disable without deleting.
- A failure badge on the sidebar row, with acknowledgement for shell jobs.

### Stats

A dashboard for the host and the work it does.

- Live CPU, memory, CPU temperature, load, network, disk and swap.
- Memory is ZFS-aware: reclaimable ARC is not counted as pressure.
- Combined 1-hour to 7-day history chart with tap-to-inspect values.
- Top CPU-consuming processes with memory footprint.
- Tokens per day, split into input, output and prompt cache.
- Cache-hit ratio, reported cost and request count per model.
- Agent hours per day, summed across parallel sessions, plus model time.
- Daily chart switches between tokens, cost and requests.
- Per-day averages, peak agent day, week-over-week token change.
- Model and project breakdowns.
- Shell and agent run history with success rates, compute time and per-job rows.

### Secrets

A `gopass` front end that stays inside Paseo.

- List, add, reveal, copy, edit and delete entries without a terminal.
- Single-value entries or gopass fields with a row-based editor.
- Values stay masked until revealed.
- Unsupported YAML is shown read-only instead of being rewritten.

## Why it fits Paseo

The Paseo daemon is the scheduler. Nothing is installed into launchd, systemd or
crontab, and removing the plugin removes every timer. Schedules survive plugin
reinstalls, and the same screen works on every device that can view the daemon.

## Typical uses

- Nightly backups, syncs and cleanup commands.
- Morning reports and periodic agent prompts.
- Watching token spend and cache efficiency across models.
- Finding the process that is pinning the machine.
- Keeping an eye on job reliability and failed runs.

## Requirements

Paseo 0.15 or newer, the `paseo` CLI on the daemon for agent schedules, and
`gopass` only if the Secrets tab is used.
