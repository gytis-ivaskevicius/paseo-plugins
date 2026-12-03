import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * The statistics surface reads three independent feeds:
 *
 * - `stats.host` samples the machine the daemon runs on, every couple of
 *   seconds, and serves a downsampled series for the live charts.
 * - `stats.usage` walks the local Pi/Oh-My-Pi session logs and rolls token
 *   usage, model cost and active agent time into local-day buckets.
 * - `stats.jobs` rolls this extension's shell-job run history into the same
 *   shape, so the same chart component can draw both.
 *
 * They are separate RPCs because they have very different refresh costs: host
 * is cheap enough to poll while the tab is open, usage is a cached filesystem
 * scan, and jobs only change when a cron job runs.
 */

export const HostRangeSchema = z.enum(["1h", "6h", "24h", "7d"]);
export type HostRange = z.infer<typeof HostRangeSchema>;

export const HostSeriesPointSchema = z.object({
  at: z.number(),
  cpuPercent: z.number(),
  memoryPercent: z.number(),
  temperatureC: z.number().nullable(),
});

export const HostDiskSchema = z.object({
  label: z.string(),
  totalBytes: z.number(),
  usedBytes: z.number(),
  freeBytes: z.number(),
  usedPercent: z.number(),
});

export type HostDisk = z.infer<typeof HostDiskSchema>;

export const HostProcessSchema = z.object({
  pid: z.number(),
  name: z.string(),
  cpuPercent: z.number(),
  memoryPercent: z.number(),
  rssBytes: z.number(),
  command: z.string(),
});
export type HostProcess = z.infer<typeof HostProcessSchema>;

export const HostStatsSchema = z.object({
  host: z.object({
    hostname: z.string(),
    platform: z.string(),
    release: z.string(),
    arch: z.string(),
    cpuModel: z.string(),
    cores: z.number(),
    uptimeSeconds: z.number(),
  }),
  current: z.object({
    at: z.number(),
    cpuPercent: z.number(),
    memoryPercent: z.number(),
    memoryUsedBytes: z.number(),
    memoryTotalBytes: z.number(),
    swapUsedBytes: z.number(),
    swapTotalBytes: z.number(),
    zfsArcBytes: z.number(),
    zfsArcReclaimableBytes: z.number(),
    temperatureC: z.number().nullable(),
    temperatureLabel: z.string().nullable(),
    load1: z.number(),
    load5: z.number(),
    load15: z.number(),
    rxBytesPerSec: z.number(),
    txBytesPerSec: z.number(),
  }),
  series: z.array(HostSeriesPointSchema),
  disks: z.array(HostDiskSchema),
  processes: z.array(HostProcessSchema),
  range: HostRangeSchema,
  generatedAt: z.number(),
});
export type HostStats = z.infer<typeof HostStatsSchema>;

export const UsageDaysSchema = z.number().int().min(0).max(3650);

const UsageTotalsSchema = z.object({
  requests: z.number(),
  cacheWarmRequests: z.number(),
  cacheColdRequests: z.number(),
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  tokens: z.number(),
  costUsd: z.number(),
  cacheHitRatio: z.number(),
  agentMs: z.number(),
  modelMs: z.number(),
  sessions: z.number(),
});
export type UsageTotals = z.infer<typeof UsageTotalsSchema>;

export const UsageDaySchema = UsageTotalsSchema.extend({
  date: z.string(),
});
export type UsageDay = z.infer<typeof UsageDaySchema>;

export const UsageModelSchema = UsageTotalsSchema.omit({ sessions: true, agentMs: true }).extend({
  provider: z.string(),
  model: z.string(),
});
export type UsageModel = z.infer<typeof UsageModelSchema>;

export const UsageProjectSchema = z.object({
  project: z.string(),
  tokens: z.number(),
  requests: z.number(),
  costUsd: z.number(),
  agentMs: z.number(),
  sessions: z.number(),
  cacheHitRatio: z.number(),
});
export type UsageProject = z.infer<typeof UsageProjectSchema>;

export const UsageStatsSchema = z.object({
  generatedAt: z.number(),
  rangeDays: UsageDaysSchema,
  timezone: z.string(),
  scanning: z.boolean(),
  scanProgress: z.number(),
  scannedFiles: z.number(),
  lastScanAt: z.number().nullable(),
  firstDay: z.string().nullable(),
  totals: UsageTotalsSchema,
  days: z.array(UsageDaySchema),
  models: z.array(UsageModelSchema),
  projects: z.array(UsageProjectSchema),
});
export type UsageStats = z.infer<typeof UsageStatsSchema>;

export const JobDaysSchema = z.number().int().min(1).max(365);

export const JobDaySchema = z.object({
  date: z.string(),
  runs: z.number(),
  failures: z.number(),
  durationMs: z.number(),
});

export const JobStatRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  running: z.boolean(),
  runs: z.number(),
  failures: z.number(),
  durationMs: z.number(),
  avgDurationMs: z.number(),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  lastExitCode: z.number().nullable(),
});

export const JobStatsSchema = z.object({
  generatedAt: z.number(),
  rangeDays: JobDaysSchema,
  totals: z.object({
    jobs: z.number(),
    enabled: z.number(),
    running: z.number(),
    runs: z.number(),
    failures: z.number(),
    successRate: z.number(),
    durationMs: z.number(),
    avgDurationMs: z.number(),
  }),
  days: z.array(JobDaySchema),
  jobs: z.array(JobStatRowSchema),
});
export type JobStats = z.infer<typeof JobStatsSchema>;

export const hostStats = defineRpc({
  name: "stats.host",
  input: z.object({ range: HostRangeSchema }),
  output: HostStatsSchema,
});

export const usageStats = defineRpc({
  name: "stats.usage",
  input: z.object({ days: UsageDaysSchema }),
  output: UsageStatsSchema,
});

export const jobStats = defineRpc({
  name: "stats.jobs",
  input: z.object({ days: JobDaysSchema }),
  output: JobStatsSchema,
});
