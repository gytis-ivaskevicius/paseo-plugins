import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

import type { UsageDay, UsageModel, UsageProject, UsageStats, UsageTotals } from "../shared/stats";
import { dataPath } from "./data-dir";

const CACHE_VERSION = 2;
const CACHE_FILE = () => dataPath("stats/usage-cache.json");
const ACTIVE_GAP_MS = 15 * 60 * 1000;
const REFRESH_MS = 30_000;
const SAVE_MS = 30 * 60 * 1000;

interface Agg {
  r: number;
  i: number;
  o: number;
  cr: number;
  cw: number;
  cacheWarmRequests: number;
  cacheColdRequests: number;
  rz: number;
  cost: number;
  ms: number;
}

interface FileState {
  offset: number;
  size: number;
  mtimeMs: number;
  project: string;
  lastAt: number | null;
  days: Record<string, Record<string, Agg>>;
  active: Record<string, number>;
}

interface Cache {
  version: number;
  files: Record<string, FileState>;
}

let cache: Cache = { version: CACHE_VERSION, files: {} };
let loaded: Promise<void> | null = null;
let scanPromise: Promise<void> | null = null;
let scanning = false;
let scanProgress = 0;
let scannedFiles = 0;
let lastScanAt: number | null = null;
let lastSaveAt = 0;
let stopped = false;

function emptyAgg(): Agg {
  return { r: 0, i: 0, o: 0, cr: 0, cw: 0, cacheWarmRequests: 0, cacheColdRequests: 0, rz: 0, cost: 0, ms: 0 };
}

function addAgg(target: Agg, source: Agg): void {
  target.r += source.r;
  target.i += source.i;
  target.o += source.o;
  target.cr += source.cr;
  target.cw += source.cw;
  target.cacheWarmRequests += source.cacheWarmRequests;
  target.cacheColdRequests += source.cacheColdRequests;
  target.rz += source.rz;
  target.cost += source.cost;
  target.ms += source.ms;
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function cacheRequestCounts(input: number, cacheRead: number, cacheWrite: number) {
  return {
    cacheWarmRequests: cacheRead > 0 ? 1 : 0,
    cacheColdRequests: cacheRead === 0 && (input > 0 || cacheWrite > 0) ? 1 : 0,
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function dayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function cutoffKey(days: number): string | null {
  if (days <= 0) return null;
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - (days - 1));
  return dayKey(cutoff.getTime());
}

function nextMidnight(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 1);
  return date.getTime();
}

function addActive(state: FileState, start: number, end: number): void {
  let from = start;
  for (let guard = 0; from < end && guard < 400; guard += 1) {
    const until = Math.min(end, nextMidnight(from));
    const key = dayKey(from);
    state.active[key] = (state.active[key] ?? 0) + (until - from);
    from = until;
  }
}

function addUsage(state: FileState, at: number, key: string, agg: Omit<Agg, "r">): void {
  const day = dayKey(at);
  const models = (state.days[day] ??= {});
  const target = (models[key] ??= emptyAgg());
  target.r += 1;
  target.i += agg.i;
  target.o += agg.o;
  target.cr += agg.cr;
  target.cw += agg.cw;
  target.cacheWarmRequests += agg.cacheWarmRequests;
  target.cacheColdRequests += agg.cacheColdRequests;
  target.rz += agg.rz;
  target.cost += agg.cost;
  target.ms += agg.ms;
}

function parseLine(state: FileState, line: string): void {
  if (line.includes('"type":"session"')) {
    try {
      const entry = JSON.parse(line) as Record<string, unknown>;
      state.project = text(entry.cwd) || state.project;
    } catch {
      return;
    }
    return;
  }
  if (!line.includes('"type":"message"') && !line.includes('"type": "message"')) return;
  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (entry.type !== "message") return;
  const message = entry.message;
  if (message === null || typeof message !== "object") return;
  const body = message as Record<string, unknown>;
  const at = Date.parse(text(entry.timestamp)) || number(body.timestamp);
  if (!Number.isFinite(at) || at <= 0) return;
  if (state.lastAt !== null && at >= state.lastAt && at - state.lastAt <= ACTIVE_GAP_MS) {
    addActive(state, state.lastAt, at);
  }
  state.lastAt = at;
  if (body.role !== "assistant") return;
  const usage = body.usage;
  if (usage === null || typeof usage !== "object") return;
  const stats = usage as Record<string, unknown>;
  const cost = stats.cost !== null && typeof stats.cost === "object" ? number((stats.cost as Record<string, unknown>).total) : number(stats.cost);
  const provider = text(body.provider) || "unknown";
  const model = text(body.model) || "unknown";
  const input = number(stats.input);
  const cacheRead = number(stats.cacheRead);
  const cacheWrite = number(stats.cacheWrite);
  addUsage(state, at, `${provider}\u0001${model}`, {
    i: input,
    o: number(stats.output),
    cr: cacheRead,
    cw: cacheWrite,
    ...cacheRequestCounts(input, cacheRead, cacheWrite),
    rz: number(stats.reasoning),
    cost,
    ms: number(body.durationMs),
  });
}

function emptyFile(): FileState {
  return {
    offset: 0,
    size: 0,
    mtimeMs: 0,
    project: "",
    lastAt: null,
    days: {},
    active: {},
  };
}

function roots(): string[] {
  const home = homedir();
  const explicit = process.env.PI_CODING_AGENT_SESSION_DIR?.trim();
  const agent = process.env.PI_CODING_AGENT_DIR?.trim() || join(home, ".pi", "agent");
  return [...new Set([...(explicit ? [explicit] : []), join(agent, "sessions")].filter((root) => existsSync(root)))];
}

async function listFiles(root: string): Promise<string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    const nested = await Promise.all(
      entries.map((entry) => {
        const path = join(root, entry.name);
        if (entry.isDirectory()) return entry.name === "context-fold" ? Promise.resolve([]) : listFiles(path);
        return entry.isFile() && entry.name.endsWith(".jsonl") ? Promise.resolve([path]) : Promise.resolve([]);
      }),
    );
    return nested.flat();
  } catch {
    return [];
  }
}

async function readNewLines(path: string, offset: number, onLine: (line: string) => void): Promise<void> {
  const input = createReadStream(path, { start: offset, encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) onLine(line);
}

async function saveCache(): Promise<void> {
  try {
    const file = CACHE_FILE();
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await writeFile(temp, JSON.stringify(cache));
    await rename(temp, file);
  } catch (error) {
    console.warn("[paseo-cron] could not save usage cache:", error);
  }
}

async function loadCache(): Promise<void> {
  if (loaded !== null) return loaded;
  loaded = (async function load() {
    try {
      const parsed = JSON.parse(await readFile(CACHE_FILE(), "utf8")) as Cache;
      cache = parsed.version === CACHE_VERSION && parsed.files ? parsed : { version: CACHE_VERSION, files: {} };
    } catch {
      cache = { version: CACHE_VERSION, files: {} };
    }
  })();
  return loaded;
}

async function scanAll(): Promise<void> {
  const files = (await Promise.all(roots().map(listFiles))).flat().sort();
  const present = new Set(files);
  let changed = false;
  for (const path of Object.keys(cache.files)) {
    if (present.has(path)) continue;
    delete cache.files[path];
    changed = true;
  }
  scannedFiles = files.length;
  scanProgress = 0;
  let done = 0;
  for (const path of files) {
    if (stopped) return;
    try {
      const info = await stat(path);
      const previous = cache.files[path];
      const unchanged = previous !== undefined && previous.mtimeMs === info.mtimeMs && previous.size === info.size;
      if (!unchanged) {
        const state = previous !== undefined && info.size >= previous.offset ? previous : emptyFile();
        await readNewLines(path, state.offset, (line) => parseLine(state, line));
        state.offset = info.size;
        state.size = info.size;
        state.mtimeMs = info.mtimeMs;
        cache.files[path] = state;
        changed = true;
      }
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") {
        delete cache.files[path];
        changed = true;
      } else console.warn("[paseo-cron] could not scan session", path, error);
    }
    done += 1;
    scanProgress = files.length === 0 ? 100 : Math.round((done / files.length) * 100);
    if (done % 40 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  if (stopped) return;
  if (changed && Date.now() - lastSaveAt > SAVE_MS) {
    await saveCache();
    lastSaveAt = Date.now();
  }
  lastScanAt = Date.now();
}

function kickScan(): void {
  if (stopped || scanPromise !== null) return;
  scanning = true;
  scanProgress = 0;
  scanPromise = scanAll()
    .catch((error: unknown) => {
      console.warn("[paseo-cron] usage scan failed:", error);
    })
    .finally(() => {
      scanning = false;
      scanPromise = null;
    });
}

export function startUsageScanner(): void {
  stopped = false;
  void (async function start() {
    await loadCache();
    kickScan();
  })();
}

export function stopUsageScanner(): void {
  stopped = true;
}

function ratio(cacheRead: number, input: number): number {
  const total = cacheRead + input;
  return total > 0 ? (cacheRead / total) * 100 : 0;
}

function totalsOf(agg: Agg, sessions: number, agentMs: number): UsageTotals {
  return {
    requests: agg.r,
    cacheWarmRequests: agg.cacheWarmRequests,
    cacheColdRequests: agg.cacheColdRequests,
    input: agg.i,
    output: agg.o,
    cacheRead: agg.cr,
    cacheWrite: agg.cw,
    reasoning: agg.rz,
    tokens: agg.i + agg.o + agg.cr + agg.cw,
    costUsd: agg.cost,
    cacheHitRatio: ratio(agg.cr, agg.i),
    agentMs,
    modelMs: agg.ms,
    sessions,
  };
}

function dateSeries(start: string, end: string): string[] {
  const result: string[] = [];
  const cursor = new Date(`${start}T00:00:00`);
  const last = new Date(`${end}T00:00:00`);
  for (let guard = 0; cursor <= last && guard < 4000; guard += 1) {
    result.push(dayKey(cursor.getTime()));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function buildStats(days: number): UsageStats {
  const cutoff = cutoffKey(days);
  const today = dayKey(Date.now());
  const fileEntries = Object.values(cache.files);
  const firstDay = fileEntries
    .flatMap((file) => [...Object.keys(file.days), ...Object.keys(file.active)])
    .sort()[0] ?? null;
  const start = cutoff ?? firstDay ?? today;
  const models = new Map<string, Agg>();
  const projects = new Map<string, { agg: Agg; agentMs: number; sessions: number }>();
  const byDay = new Map<string, { agg: Agg; activeMs: number; sessions: number }>();
  const dayFor = (key: string) => {
    const existing = byDay.get(key);
    if (existing !== undefined) return existing;
    const created = { agg: emptyAgg(), activeMs: 0, sessions: 0 };
    byDay.set(key, created);
    return created;
  };
  const totals = emptyAgg();
  let totalSessions = 0;
  let totalAgentMs = 0;

  for (const file of fileEntries) {
    const sessionDays = new Set<string>();
    for (const [day, dayModels] of Object.entries(file.days)) {
      if (day < start) continue;
      sessionDays.add(day);
      for (const [modelKey, agg] of Object.entries(dayModels)) {
        addAgg(dayFor(day).agg, agg);
        addAgg(totals, agg);
        const modelAgg = models.get(modelKey) ?? emptyAgg();
        addAgg(modelAgg, agg);
        models.set(modelKey, modelAgg);
        const projectKey = file.project || "Unknown project";
        const project = projects.get(projectKey) ?? { agg: emptyAgg(), agentMs: 0, sessions: 0 };
        addAgg(project.agg, agg);
        projects.set(projectKey, project);
      }
    }
    for (const [day, ms] of Object.entries(file.active)) {
      if (day < start) continue;
      sessionDays.add(day);
      dayFor(day).activeMs += ms;
      totalAgentMs += ms;
      const projectKey = file.project || "Unknown project";
      const project = projects.get(projectKey) ?? { agg: emptyAgg(), agentMs: 0, sessions: 0 };
      project.agentMs += ms;
      projects.set(projectKey, project);
    }
    if (sessionDays.size > 0) {
      totalSessions += 1;
      for (const day of sessionDays) dayFor(day).sessions += 1;
      const projectKey = file.project || "Unknown project";
      const project = projects.get(projectKey) ?? { agg: emptyAgg(), agentMs: 0, sessions: 0 };
      project.sessions += 1;
      projects.set(projectKey, project);
    }
  }

  const dayRows: UsageDay[] = dateSeries(start, today).map((date) => {
    const entry = byDay.get(date) ?? { agg: emptyAgg(), activeMs: 0, sessions: 0 };
    return { date, ...totalsOf(entry.agg, entry.sessions, entry.activeMs) };
  });

  const modelRows: UsageModel[] = [...models.entries()]
    .map(([key, agg]) => {
      const [provider, model] = key.split("\u0001");
      return { provider: provider ?? "unknown", model: model ?? key, ...totalsOf(agg, 0, 0) };
    })
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 20);

  const projectRows: UsageProject[] = [...projects.entries()]
    .map(([project, entry]) => ({
      project,
      tokens: entry.agg.i + entry.agg.o + entry.agg.cr + entry.agg.cw,
      requests: entry.agg.r,
      costUsd: entry.agg.cost,
      agentMs: entry.agentMs,
      sessions: entry.sessions,
      cacheHitRatio: ratio(entry.agg.cr, entry.agg.i),
    }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 8);

  return {
    generatedAt: Date.now(),
    rangeDays: days,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    scanning,
    scanProgress,
    scannedFiles,
    lastScanAt,
    firstDay,
    totals: totalsOf(totals, totalSessions, totalAgentMs),
    days: dayRows,
    models: modelRows,
    projects: projectRows,
  };
}

export async function readUsageStats(days: number): Promise<UsageStats> {
  await loadCache();
  if (!stopped && !scanning && (lastScanAt === null || Date.now() - lastScanAt > REFRESH_MS)) kickScan();
  return buildStats(days);
}
