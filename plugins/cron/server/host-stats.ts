import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statfsSync, writeFileSync } from "node:fs";
import { arch, cpus, freemem, hostname, loadavg, platform, release, totalmem, uptime } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import type { HostDisk, HostProcess, HostRange, HostStats } from "../shared/stats";
import { dataPath } from "./data-dir";

const SAMPLE_MS = 2_000;
const LIVE_POINTS = 1_800;
const PERSIST_MS = 30_000;
const HISTORY_MS = 7 * 24 * 60 * 60 * 1000;
const HISTORY_FILE = () => dataPath("stats/host-history-v2.jsonl");

type Point = { t: number; cpu: number; mem: number; temp: number | null };
type Tick = Point & {
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  swapUsedBytes: number;
  swapTotalBytes: number;
  zfsArcBytes: number;
  zfsArcReclaimableBytes: number;
  temperatureLabel: string | null;
  load1: number;
  load5: number;
  load15: number;
  rxBytesPerSec: number;
  txBytesPerSec: number;
};

const run = promisify(execFile);

const RANGE_MS: Record<HostRange, number> = {
  "1h": 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
};

const BUCKETS: Record<HostRange, number> = { "1h": 60, "6h": 72, "24h": 96, "7d": 84 };

let live: Point[] = [];
let history: Point[] = [];
let latest: Tick | null = null;
let timer: NodeJS.Timeout | null = null;
let lastPersistedAt = 0;
let previousCpu: { idle: number; total: number } | null = null;
let previousNet: { at: number; rx: number; tx: number } | null = null;
let temperature: { path: string; label: string } | null | undefined;
let temperatureCheckedAt = 0;
let ready: Promise<void> | null = null;
let processCache: { at: number; rows: HostProcess[] } = { at: 0, rows: [] };
let processPromise: Promise<HostProcess[]> | null = null;

function cpuTimes(): { idle: number; total: number } {
  return cpus().reduce(
    (sum, cpu) => {
      const times = cpu.times;
      return {
        idle: sum.idle + times.idle,
        total: sum.total + times.user + times.nice + times.sys + times.idle + times.irq,
      };
    },
    { idle: 0, total: 0 },
  );
}

function cpuPercent(): number {
  const now = cpuTimes();
  if (previousCpu === null) {
    previousCpu = now;
    return 0;
  }
  const idle = now.idle - previousCpu.idle;
  const total = now.total - previousCpu.total;
  previousCpu = now;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - idle / total) * 100));
}

function zfsArc(): { size: number; min: number } {
  try {
    const text = readFileSync("/proc/spl/kstat/zfs/arcstats", "utf8");
    const value = (name: string): number => {
      const match = text.match(new RegExp(`^${name}\\s+\\d+\\s+(\\d+)`, "m"));
      return match ? Number(match[1]) : 0;
    };
    return { size: value("size"), min: value("c_min") };
  } catch {
    return { size: 0, min: 0 };
  }
}

function memory(): {
  percent: number;
  used: number;
  total: number;
  swapUsed: number;
  swapTotal: number;
  zfsArc: number;
  zfsArcReclaimable: number;
} {
  try {
    const text = readFileSync("/proc/meminfo", "utf8");
    const value = (name: string): number => {
      const match = text.match(new RegExp(`^${name}:\\s+(\\d+)`, "m"));
      return match ? Number(match[1]) * 1024 : 0;
    };
    const total = value("MemTotal");
    const available = value("MemAvailable") || value("MemFree");
    const swapTotal = value("SwapTotal");
    const swapFree = value("SwapFree");
    const arc = zfsArc();
    const arcReclaimable = Math.max(0, arc.size - arc.min);
    if (total > 0) {
      const effectiveAvailable = Math.min(total, available + arcReclaimable);
      const used = Math.max(0, total - effectiveAvailable);
      return {
        percent: (used / total) * 100,
        used,
        total,
        swapUsed: Math.max(0, swapTotal - swapFree),
        swapTotal,
        zfsArc: arc.size,
        zfsArcReclaimable: arcReclaimable,
      };
    }
  } catch {
    // /proc is absent on macOS; fall through to the portable numbers.
  }
  const total = totalmem();
  const free = freemem();
  return {
    percent: total > 0 ? ((total - free) / total) * 100 : 0,
    used: total - free,
    total,
    swapUsed: 0,
    swapTotal: 0,
    zfsArc: 0,
    zfsArcReclaimable: 0,
  };
}

function cpuTemperature(): { celsius: number; label: string } | null {
  if (temperature === undefined || Date.now() - temperatureCheckedAt > 60_000) {
    temperature = findTemperatureSensor();
    temperatureCheckedAt = Date.now();
  }
  if (temperature === null) return null;
  try {
    const raw = Number(readFileSync(temperature.path, "utf8").trim());
    if (!Number.isFinite(raw)) return null;
    return { celsius: raw / 1000, label: temperature.label };
  } catch {
    temperature = undefined;
    return null;
  }
}

function findTemperatureSensor(): { path: string; label: string } | null {
  const preferred = [
    ["k10temp", 5],
    ["coretemp", 5],
    ["zenpower", 5],
    ["cpu_thermal", 4],
    ["soc_thermal", 3],
    ["acpitz", 1],
  ] as const;
  let best: { path: string; label: string; score: number } | null = null;
  try {
    for (const entry of readdirSync("/sys/class/hwmon")) {
      const dir = `/sys/class/hwmon/${entry}`;
      const name = readFileSync(join(dir, "name"), "utf8").trim();
      const score = preferred.find(([prefix]) => name.startsWith(prefix))?.[1] ?? 0;
      if (score === 0) continue;
      for (const file of readdirSync(dir)) {
        if (!/^temp\d+_input$/.test(file)) continue;
        const labelFile = join(dir, file.replace("_input", "_label"));
        const label = existsSync(labelFile) ? readFileSync(labelFile, "utf8").trim() : name;
        if (best === null || score > best.score) best = { path: join(dir, file), label: `${name} ${label}`, score };
      }
    }
  } catch {
    // Continue to thermal zones below.
  }
  if (best !== null) return best;
  try {
    for (const entry of readdirSync("/sys/class/thermal")) {
      if (!entry.startsWith("thermal_zone")) continue;
      const dir = `/sys/class/thermal/${entry}`;
      const type = readFileSync(join(dir, "type"), "utf8").trim();
      if (!/cpu|pkg|soc|acpitz/i.test(type)) continue;
      return { path: join(dir, "temp"), label: type };
    }
  } catch {
    return null;
  }
  return null;
}

async function loadProcesses(): Promise<HostProcess[]> {
  const args =
    platform() === "darwin"
      ? ["-axo", "pid=,comm=,%cpu=,%mem=,rss=,args=", "-r"]
      : ["-eo", "pid=,comm=,%cpu=,%mem=,rss=,args=", "--sort=-%cpu"];
  try {
    const { stdout } = await run("ps", args, { timeout: 3_000, maxBuffer: 512 * 1024, encoding: "utf8" });
    return stdout
      .split("\n")
      .flatMap((line) => {
        const match = line.match(/^\s*(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(.*)$/);
        if (match === null) return [];
        const pid = Number(match[1]);
        const name = match[2] ?? "process";
        const cpu = Number(match[3]);
        const memory = Number(match[4]);
        const rss = Number(match[5]);
        if (!Number.isFinite(pid) || !Number.isFinite(cpu) || !Number.isFinite(memory)) return [];
        return [
          {
            pid,
            name,
            cpuPercent: Math.max(0, cpu),
            memoryPercent: Math.max(0, memory),
            rssBytes: Number.isFinite(rss) ? rss * 1024 : 0,
            command: (match[6] ?? name).trim().slice(0, 140),
          },
        ];
      })
      .sort((a, b) => b.cpuPercent - a.cpuPercent)
      .slice(0, 12);
  } catch {
    return [];
  }
}

async function topProcesses(): Promise<HostProcess[]> {
  if (Date.now() - processCache.at < 5_000) return processCache.rows;
  if (processPromise !== null) return processPromise;
  processPromise = loadProcesses()
    .then((rows) => {
      processCache = { at: Date.now(), rows };
      return rows;
    })
    .finally(() => {
      processPromise = null;
    });
  return processPromise;
}

function network(): { rx: number; tx: number } {
  try {
    const text = readFileSync("/proc/net/dev", "utf8");
    let rx = 0;
    let tx = 0;
    for (const line of text.split("\n").slice(2)) {
      const [namePart, rest] = line.split(":");
      if (!rest) continue;
      const name = (namePart ?? "").trim();
      if (/^(lo|veth|docker|br-|virbr|tailscale)/.test(name)) continue;
      const values = rest.trim().split(/\s+/).map(Number);
      rx += values[0] ?? 0;
      tx += values[8] ?? 0;
    }
    return { rx, tx };
  } catch {
    return { rx: 0, tx: 0 };
  }
}

function sample(now = Date.now()): Tick {
  const mem = memory();
  const temp = cpuTemperature();
  const net = network();
  const dt = previousNet === null ? 0 : (now - previousNet.at) / 1000;
  const rates =
    previousNet === null || dt <= 0
      ? { rx: 0, tx: 0 }
      : { rx: Math.max(0, (net.rx - previousNet.rx) / dt), tx: Math.max(0, (net.tx - previousNet.tx) / dt) };
  previousNet = { at: now, ...net };
  const [l1, l5, l15] = loadavg();
  const point: Point = { t: now, cpu: cpuPercent(), mem: mem.percent, temp: temp?.celsius ?? null };
  const tick: Tick = {
    ...point,
    memoryUsedBytes: mem.used,
    memoryTotalBytes: mem.total,
    swapUsedBytes: mem.swapUsed,
    swapTotalBytes: mem.swapTotal,
    zfsArcBytes: mem.zfsArc,
    zfsArcReclaimableBytes: mem.zfsArcReclaimable,
    temperatureLabel: temp?.label ?? null,
    load1: l1 ?? 0,
    load5: l5 ?? 0,
    load15: l15 ?? 0,
    rxBytesPerSec: rates.rx,
    txBytesPerSec: rates.tx,
  };
  live.push(point);
  if (live.length > LIVE_POINTS) live = live.slice(-LIVE_POINTS);
  latest = tick;
  persist(now, point);
  return tick;
}

function persist(now: number, point: Point): void {
  if (now - lastPersistedAt < PERSIST_MS) return;
  lastPersistedAt = now;
  history.push(point);
  const cutoff = now - HISTORY_MS;
  history = history.filter((entry) => entry.t >= cutoff);
  try {
    const file = HISTORY_FILE();
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(point)}\n`);
    if (history.length > 22_000) {
      writeFileSync(file, `${history.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
    }
  } catch (error) {
    console.warn("[paseo-cron] could not persist host stats:", error);
  }
}

async function loadHistory(): Promise<void> {
  history = [];
  try {
    const text = readFileSync(HISTORY_FILE(), "utf8");
    const cutoff = Date.now() - HISTORY_MS;
    history = text
      .split("\n")
      .filter((line) => line.trim() !== "")
      .flatMap((line) => {
        try {
          const point = JSON.parse(line) as Point;
          return Number.isFinite(point.t) && point.t >= cutoff ? [point] : [];
        } catch {
          return [];
        }
      })
      .sort((a, b) => a.t - b.t);
  } catch {
    history = [];
  }
}

function downsample(points: Point[], start: number, now: number, buckets: number): Point[] {
  if (points.length === 0) return [];
  const width = Math.max(1, (now - start) / buckets);
  const sums = new Map<number, { cpu: number; mem: number; temp: number; tempCount: number; count: number }>();
  for (const point of points) {
    const index = Math.min(buckets - 1, Math.max(0, Math.floor((point.t - start) / width)));
    const bucket = sums.get(index) ?? { cpu: 0, mem: 0, temp: 0, tempCount: 0, count: 0 };
    bucket.cpu += point.cpu;
    bucket.mem += point.mem;
    if (point.temp !== null && Number.isFinite(point.temp)) {
      bucket.temp += point.temp;
      bucket.tempCount += 1;
    }
    bucket.count += 1;
    sums.set(index, bucket);
  }
  return [...sums.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, bucket]) => ({
      t: Math.round(start + (index + 0.5) * width),
      cpu: bucket.cpu / bucket.count,
      mem: bucket.mem / bucket.count,
      temp: bucket.tempCount > 0 ? bucket.temp / bucket.tempCount : null,
    }));
}

function decodeMount(value: string): string {
  return value.replace(/\\([0-7]{3})/g, (_, octal: string) => String.fromCharCode(Number.parseInt(octal, 8)));
}

function disks(): HostDisk[] {
  try {
    const rows = readFileSync("/proc/mounts", "utf8")
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .filter((row) => row.length >= 2 && (row[0] ?? "").startsWith("/") && row[0] !== "/dev/loop0")
      .filter((row) => !/^(proc|sysfs|devtmpfs|devpts|tmpfs|securityfs|cgroup|cgroup2|pstore|efivarfs|bpf|tracefs|debugfs|configfs|fusectl|mqueue|hugetlbfs|ramfs|overlay|nsfs)$/.test(row[2] ?? ""))
      .map((row) => ({ label: decodeMount(row[1] ?? ""), path: decodeMount(row[1] ?? "") }));
    const roots = rows.some((row) => row.label === "/") ? rows : [{ label: "/", path: "/" }, ...rows];
    const seen = new Set<string>();
    return roots.flatMap((row) => {
      if (seen.has(row.label)) return [];
      seen.add(row.label);
      try {
        const info = statfsSync(row.path);
        const bsize = Number(info.bsize);
        const total = Number(info.blocks) * bsize;
        const free = Number(info.bavail) * bsize;
        const used = Math.max(0, total - Number(info.bfree) * bsize);
        if (total <= 0) return [];
        return [
          {
            label: row.label,
            totalBytes: total,
            usedBytes: used,
            freeBytes: free,
            usedPercent: Math.max(0, Math.min(100, (used / total) * 100)),
          },
        ];
      } catch {
        return [];
      }
    }).slice(0, 6);
  } catch {
    try {
      const info = statfsSync("/");
      const bsize = Number(info.bsize);
      const total = Number(info.blocks) * bsize;
      const free = Number(info.bavail) * bsize;
      const used = Math.max(0, total - Number(info.bfree) * bsize);
      return [{ label: "/", totalBytes: total, usedBytes: used, freeBytes: free, usedPercent: (used / total) * 100 }];
    } catch {
      return [];
    }
  }
}

export function startHostSampler(): void {
  if (timer !== null) return;
  ready = loadHistory();
  void ready.then(() => {
    sample();
    timer = setInterval(() => sample(), SAMPLE_MS);
    timer.unref?.();
  });
}

export function stopHostSampler(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

export async function readHostStats(range: HostRange): Promise<HostStats> {
  if (ready !== null) await ready;
  if (latest === null) sample();
  const now = Date.now();
  const start = now - RANGE_MS[range];
  const merged = new Map<number, Point>();
  for (const point of history) if (point.t >= start) merged.set(point.t, point);
  for (const point of live) if (point.t >= start) merged.set(point.t, point);
  const points = [...merged.values()].sort((a, b) => a.t - b.t);
  const series = downsample(points, start, now, BUCKETS[range]);
  const tick = latest ?? sample(now);
  const cpu = cpus()[0];
  return {
    host: {
      hostname: hostname(),
      platform: platform(),
      release: release(),
      arch: arch(),
      cpuModel: cpu?.model?.trim() ?? "CPU",
      cores: cpus().length,
      uptimeSeconds: uptime(),
    },
    current: {
      at: tick.t,
      cpuPercent: tick.cpu,
      memoryPercent: tick.mem,
      memoryUsedBytes: tick.memoryUsedBytes,
      memoryTotalBytes: tick.memoryTotalBytes,
      swapUsedBytes: tick.swapUsedBytes,
      swapTotalBytes: tick.swapTotalBytes,
      zfsArcBytes: tick.zfsArcBytes,
      zfsArcReclaimableBytes: tick.zfsArcReclaimableBytes,
      temperatureC: tick.temp,
      temperatureLabel: tick.temperatureLabel,
      load1: tick.load1,
      load5: tick.load5,
      load15: tick.load15,
      rxBytesPerSec: tick.rxBytesPerSec,
      txBytesPerSec: tick.txBytesPerSec,
    },
    series: series.map((point) => ({ at: point.t, cpuPercent: point.cpu, memoryPercent: point.mem, temperatureC: point.temp })),
    disks: disks(),
    processes: await topProcesses(),
    range,
    generatedAt: now,
  };
}
