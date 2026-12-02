import type { JobStats } from "../shared/stats";
import { listJobsHandler } from "./jobs";
import { readAllRuns } from "./store";

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function dayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function cutoffKey(days: number): string {
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - (days - 1));
  return dayKey(cutoff.getTime());
}

function dateSeries(start: string, end: string): string[] {
  const result: string[] = [];
  const cursor = new Date(`${start}T00:00:00`);
  const last = new Date(`${end}T00:00:00`);
  for (let guard = 0; cursor <= last && guard < 400; guard += 1) {
    result.push(dayKey(cursor.getTime()));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

export async function readJobStats(days: number): Promise<JobStats> {
  const start = cutoffKey(days);
  const today = dayKey(Date.now());
  const jobs = (await listJobsHandler()).jobs;
  const withRuns = await Promise.all(
    jobs.map(async (job) => {
      const runs = (await readAllRuns(job.id)).filter((run) => dayKey(Date.parse(run.startedAt)) >= start);
      return { job, runs };
    }),
  );
  const daysMap = new Map<string, { runs: number; failures: number; durationMs: number }>();
  let runs = 0;
  let failures = 0;
  let durationMs = 0;
  const rows = withRuns.map(({ job, runs: jobRuns }) => {
    const failed = jobRuns.filter((run) => run.exitCode !== 0);
    const total = jobRuns.reduce((sum, run) => sum + run.durationMs, 0);
    for (const run of jobRuns) {
      const key = dayKey(Date.parse(run.startedAt));
      const bucket = daysMap.get(key) ?? { runs: 0, failures: 0, durationMs: 0 };
      bucket.runs += 1;
      bucket.failures += run.exitCode === 0 ? 0 : 1;
      bucket.durationMs += run.durationMs;
      daysMap.set(key, bucket);
    }
    runs += jobRuns.length;
    failures += failed.length;
    durationMs += total;
    return {
      id: job.id,
      name: job.name,
      enabled: job.enabled,
      running: job.running,
      runs: jobRuns.length,
      failures: failed.length,
      durationMs: total,
      avgDurationMs: jobRuns.length > 0 ? total / jobRuns.length : 0,
      lastRunAt: jobRuns[0]?.startedAt ?? job.recentRuns[0]?.startedAt ?? null,
      nextRunAt: job.nextRun,
      lastExitCode: job.lastExitCode,
    };
  });
  const daysRows = dateSeries(start, today).map((date) => {
    const bucket = daysMap.get(date) ?? { runs: 0, failures: 0, durationMs: 0 };
    return { date, ...bucket };
  });
  return {
    generatedAt: Date.now(),
    rangeDays: days,
    totals: {
      jobs: jobs.length,
      enabled: jobs.filter((job) => job.enabled).length,
      running: jobs.filter((job) => job.running).length,
      runs,
      failures,
      successRate: runs > 0 ? ((runs - failures) / runs) * 100 : 100,
      durationMs,
      avgDurationMs: runs > 0 ? durationMs / runs : 0,
    },
    days: daysRows,
    jobs: rows.sort((a, b) => b.runs - a.runs || b.failures - a.failures).slice(0, 12),
  };
}
