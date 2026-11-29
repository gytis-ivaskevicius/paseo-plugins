import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { promisify } from "node:util";

import { describeCron, describeInterval, parseCron } from "../shared/cron";
import type { AgentSchedule, ScheduleSpecInput } from "../shared/schedules";

const exec = promisify(execFile);

type RawCadence =
  | { type: "every"; everyMs: number }
  | { type: "cron"; expression: string; timezone?: string | null };

type RawRun = {
  id: string;
  status: "running" | "failed" | "succeeded";
  startedAt: string;
  endedAt: string | null;
  output: string | null;
  error: string | null;
};

type RawSchedule = {
  id: string;
  name: string | null;
  prompt: string;
  cadence: RawCadence;
  target: { type: "new-agent"; config: { provider: string; cwd: string; model?: string | null } };
  status: "active" | "paused" | "completed";
  createdAt: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runs: RawRun[];
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cliError(error: unknown): string {
  const stderr = (error as { stderr?: string }).stderr ?? "";
  if (stderr.trim() !== "") {
    try {
      const body = JSON.parse(stderr) as { error?: { userMessage?: string; message?: string } };
      const message = body.error?.userMessage ?? body.error?.message;
      if (message) return message;
    } catch {
      return stderr.trim();
    }
  }
  return messageOf(error);
}

async function cli<T>(args: string[]): Promise<T> {
  let stdout: string;
  try {
    const result = await exec("paseo", ["schedule", ...args, "--json"], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
    stdout = result.stdout;
  } catch (error) {
    throw new Error(cliError(error));
  }
  const body = JSON.parse(stdout) as T | { error?: { userMessage?: string; message?: string } };
  if (body !== null && typeof body === "object" && "error" in body && body.error !== undefined) {
    throw new Error(body.error.userMessage ?? body.error.message ?? "The paseo CLI returned an error");
  }
  return body as T;
}

function duration(seconds: number): string {
  if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

function providerText(config: RawSchedule["target"]["config"]): string {
  return config.model === null || config.model === undefined || config.model === ""
    ? config.provider
    : `${config.provider}/${config.model}`;
}

function nameOf(schedule: RawSchedule): string {
  if (schedule.name !== null && schedule.name.trim() !== "") return schedule.name;
  const first = schedule.prompt.split("\n")[0] ?? "";
  return first.trim().slice(0, 60) || schedule.id;
}

function cadenceOf(schedule: RawSchedule): AgentSchedule["cadence"] {
  if (schedule.cadence.type === "every") {
    const seconds = schedule.cadence.everyMs / 1000;
    return { type: "interval", seconds, description: describeInterval(seconds) };
  }
  const parsed = parseCron(schedule.cadence.expression);
  return {
    type: "cron",
    expression: schedule.cadence.expression,
    timezone: schedule.cadence.timezone ?? null,
    description: parsed.ok ? describeCron(parsed.fields) : schedule.cadence.expression,
  };
}

function toAgentSchedule(raw: RawSchedule): AgentSchedule {
  const runs = [...raw.runs]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 20)
    .map((run) => ({
      id: run.id,
      status: run.status,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      output: run.output,
      error: run.error,
    }));
  return {
    id: raw.id,
    name: nameOf(raw),
    prompt: raw.prompt,
    cadence: cadenceOf(raw),
    status: raw.status,
    provider: providerText(raw.target.config),
    model: raw.target.config.model ?? null,
    cwd: raw.target.config.cwd,
    createdAt: raw.createdAt,
    nextRunAt: raw.nextRunAt,
    lastRunAt: raw.lastRunAt,
    runs,
  };
}

async function inspectRaw(id: string): Promise<RawSchedule> {
  return cli<RawSchedule>(["inspect", id]);
}

function cadenceFlags(spec: ScheduleSpecInput): string[] {
  if (spec.schedule.type === "interval") return ["--every", duration(spec.schedule.seconds)];
  const flags = ["--cron", spec.schedule.expression];
  const zone = spec.timezone.trim();
  return zone === "" ? flags : [...flags, "--timezone", zone];
}

function providerFlags(provider: string): string[] {
  const parts = provider.trim().split(/\s*\/\s*/);
  const name = parts[0] ?? "";
  const model = parts.slice(1).join("/");
  return name === "" ? [] : model === "" ? ["--provider", name] : ["--provider", `${name}/${model}`];
}

function assertSpec(spec: ScheduleSpecInput): void {
  if (spec.name.trim() === "") throw new Error("Give the schedule a name");
  if (spec.prompt.trim() === "") throw new Error("Give the agent a prompt");
  if (spec.provider.trim() === "") throw new Error("Choose a provider");
  if (spec.schedule.type === "interval" && (!Number.isInteger(spec.schedule.seconds) || spec.schedule.seconds < 1)) {
    throw new Error("The interval must be a whole number of seconds");
  }
  if (spec.schedule.type === "cron") {
    const parsed = parseCron(spec.schedule.expression);
    if (!parsed.ok) throw new Error(parsed.error);
  }
}

export async function listSchedulesHandler(): Promise<{ schedules: AgentSchedule[] }> {
  const rows = await cli<{ id: string }[]>(["ls"]);
  const schedules = await Promise.all(rows.map(async (row) => toAgentSchedule(await inspectRaw(row.id))));
  return { schedules };
}

export async function createScheduleHandler(spec: ScheduleSpecInput): Promise<AgentSchedule> {
  assertSpec(spec);
  const row = await cli<{ id: string }>([
    "create",
    spec.prompt.trim(),
    "--name",
    spec.name.trim(),
    "--cwd",
    spec.cwd.trim() === "" ? homedir() : spec.cwd.trim(),
    ...providerFlags(spec.provider),
    ...cadenceFlags(spec),
  ]);
  return toAgentSchedule(await inspectRaw(row.id));
}

export async function updateScheduleHandler(input: { id: string; spec: ScheduleSpecInput }): Promise<AgentSchedule> {
  assertSpec(input.spec);
  const current = await inspectRaw(input.id);
  const args = ["update", input.id];
  const spec = input.spec;
  const unnamed = current.name === null && spec.name === nameOf(current);
  if (!unnamed && spec.name !== (current.name ?? "")) args.push("--name", spec.name);
  if (spec.prompt !== current.prompt) args.push("--prompt", spec.prompt);
  if (spec.provider !== providerText(current.target.config)) {
    const parts = spec.provider.trim().split(/\s*\/\s*/);
    const provider = parts[0] ?? "";
    const model = parts.slice(1).join("/");
    args.push("--provider", provider);
    if (model !== "") args.push("--model", model);
  }
  const cwd = spec.cwd.trim() === "" ? homedir() : spec.cwd.trim();
  if (cwd !== current.target.config.cwd) args.push("--cwd", cwd);
  if (spec.schedule.type === "cron") {
    if (
      spec.schedule.expression !== (current.cadence.type === "cron" ? current.cadence.expression : "") ||
      spec.timezone.trim() !== (current.cadence.type === "cron" ? current.cadence.timezone ?? "" : "")
    ) {
      args.push(...cadenceFlags(spec));
    }
  } else if (current.cadence.type !== "every" || current.cadence.everyMs !== spec.schedule.seconds * 1000) {
    args.push(...cadenceFlags(spec));
  }
  if (args.length === 2) return toAgentSchedule(current);
  await cli(args);
  return toAgentSchedule(await inspectRaw(input.id));
}

async function action(id: string, command: string): Promise<AgentSchedule> {
  await cli([command, id]);
  return toAgentSchedule(await inspectRaw(id));
}

export function runScheduleOnceHandler(input: { id: string }): Promise<AgentSchedule> {
  return action(input.id, "run-once");
}

export function pauseScheduleHandler(input: { id: string }): Promise<AgentSchedule> {
  return action(input.id, "pause");
}

export function resumeScheduleHandler(input: { id: string }): Promise<AgentSchedule> {
  return action(input.id, "resume");
}

export async function deleteScheduleHandler(input: { id: string }): Promise<Record<string, never>> {
  await cli(["delete", input.id]);
  return {};
}
