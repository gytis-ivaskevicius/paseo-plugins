# Cron jobs

One Paseo sidebar row with **Jobs** and **Secrets** tabs. Jobs is one list for
all recurring work: shell commands run by the Paseo daemon, and agent prompts run
by Paseo's own scheduler. Secrets manages `gopass` entries.

## What it does

Each row is a "Command" or an "Agent" with its name, cadence, next run and last
result. Creating one asks which kind it is: a shell command plus a cron
expression or fixed interval, or a prompt plus a provider, working directory and
cadence. A row's detail pane holds its configuration, recent runs and, for a
shell job, its log tail.

Shell commands run through your login shell, so they see the same `PATH` and
startup files as a terminal. Agent schedules start a new agent with the prompt
on each run; the plugin manages them through the `paseo schedule` CLI, and does
not touch heartbeats or schedules aimed at an existing agent.

A red badge beside the sidebar row counts either kind whose last run failed.
Opening a failing shell job acknowledges it; agent failures are not
acknowledgeable from this plugin.

## How it works

The plugin's daemon process holds one timer per enabled shell job. Agent
schedules stay in Paseo's own store and are driven by Paseo. Shell jobs, logs
and run history are files under the plugin's data directory, so they survive a
plugin reinstall. Cron expressions are read in the daemon's time zone unless a
job names one.

The Secrets tab talks to the operator's `gopass` store. Listing entries never
decrypts their values; writing one pipes it to `gopass insert -f` on stdin. The
field editor writes the `---` + `key: value` shape and refuses to rewrite a YAML
body it does not understand; such entries are shown read-only.

## Requirements and limits

Paseo 0.15 or newer, the `paseo` CLI on the daemon's `PATH`, and `gopass` only if
the Secrets tab is used. The plugin links `~/.local/share/gopass/stores/root` to the store when the mount is missing; it must resolve to the same directory as `PASSWORD_STORE_DIR`. The daemon must be running for a shell job to fire:
a run missed while it was stopped is not replayed, and a machine that was asleep
gets one run when it wakes. A trigger that arrives while the previous shell run
is still going is skipped and noted in the log.

## Data

Shell jobs live in `jobs.json` under Paseo's plugin data directory, beside a log
and a JSON-lines history per job. Native schedules stay in
`$PASEO_HOME/schedules/`, and secrets stay in the `gopass` store. Nothing is
migrated when the plugin is reinstalled.
