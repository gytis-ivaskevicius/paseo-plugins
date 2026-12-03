import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useEffect, useMemo, useState } from "react";

import type { AgentSchedule } from "../shared/schedules";
import { hostStats, jobStats, usageStats, type HostStats, type JobStats, type UsageStats } from "../shared/stats";

type Theme = PluginScreenProps["theme"];
type Layout = PluginScreenProps["layout"];

interface StatsPaneProps {
  theme: Theme;
  layout: Layout;
  schedules: AgentSchedule[];
  active: boolean;
}

const RANGE_LABELS = { "1h": "1h", "6h": "6h", "24h": "24h", "7d": "7d" } as const;
const HOST_BUCKETS = { "1h": 60, "6h": 72, "24h": 96, "7d": 84 } as const;
const USAGE_RANGES = [1, 7, 30, 90, 0] as const;
const JOB_RANGES = [7, 30, 90] as const;

const state = {
  hostRange: "1h" as keyof typeof RANGE_LABELS,
  usageDays: 30,
  jobDays: 30,
  chartMetric: "tokens" as "tokens" | "cost" | "requests",
};

function withAlpha(color: string, alpha: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}${alpha}` : color;
}

function compact(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}k`;
  return String(Math.round(value));
}

function bytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const power = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const scaled = value / 1024 ** power;
  return `${scaled.toFixed(power >= 3 && scaled >= 10 ? 0 : 1)} ${units[power]}`;
}

function hours(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0.0 h";
  const value = ms / 3_600_000;
  return value >= 10 ? `${value.toFixed(0)} h` : `${value.toFixed(1)} h`;
}

function runTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

function money(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  if (value < 0.01) return "<$0.01";
  return `$${value.toFixed(value >= 100 ? 0 : 2)}`;
}

function timeAt(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function dayLabel(key: string, long = false): string {
  const date = new Date(`${key}T00:00:00`);
  if (Number.isNaN(date.getTime())) return key;
  return date.toLocaleDateString(undefined, long ? { weekday: "short", month: "short", day: "numeric" } : { month: "short", day: "numeric" });
}

function relative(iso: string | null): string {
  if (iso === null) return "—";
  const seconds = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(seconds)) return iso;
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  const days = Math.round(seconds / 86_400);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

function nextAt(iso: string | null): string {
  if (iso === null) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function levelColor(theme: Theme, percent: number, kind: "percent" | "temperature" = "percent"): string {
  if (kind === "temperature") {
    if (percent >= 85) return theme.colors.statusDanger;
    if (percent >= 72) return theme.colors.statusWarning;
    return theme.colors.statusSuccess;
  }
  if (percent >= 90) return theme.colors.statusDanger;
  if (percent >= 75) return theme.colors.statusWarning;
  return theme.colors.statusSuccess;
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function keyOf(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function rangeKeys(days: number): string[] {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const result: string[] = [];
  for (let guard = 0; guard < 400; guard += 1) {
    result.push(keyOf(start.getTime()));
    start.setDate(start.getDate() + 1);
    if (keyOf(start.getTime()) > keyOf(Date.now())) break;
  }
  return result;
}

function schedulesInRange(schedules: AgentSchedule[], days: number) {
  const keys = rangeKeys(days);
  const cutoff = keys[0] ?? keyOf(Date.now());
  const byDay = new Map(keys.map((key) => [key, { runs: 0, failures: 0, durationMs: 0 }]));
  let runs = 0;
  let failures = 0;
  let durationMs = 0;
  for (const schedule of schedules) {
    for (const run of schedule.runs) {
      const start = Date.parse(run.startedAt);
      if (!Number.isFinite(start) || keyOf(start) < cutoff) continue;
      const bucket = byDay.get(keyOf(start));
      if (bucket === undefined) continue;
      bucket.runs += 1;
      bucket.failures += run.status === "failed" ? 1 : 0;
      if (run.endedAt !== null) bucket.durationMs += Math.max(0, Date.parse(run.endedAt) - start);
      runs += 1;
      failures += run.status === "failed" ? 1 : 0;
      if (run.endedAt !== null) durationMs += Math.max(0, Date.parse(run.endedAt) - start);
    }
  }
  return {
    runs,
    failures,
    durationMs,
    active: schedules.filter((schedule) => schedule.status === "active").length,
    failing: schedules.filter((schedule) => schedule.runs[0]?.status === "failed").length,
    days: [...byDay.entries()].map(([date, value]) => ({ date, ...value })),
    rows: schedules
      .map((schedule) => ({
        schedule,
        runs: schedule.runs.filter((run) => {
          const start = Date.parse(run.startedAt);
          return Number.isFinite(start) && keyOf(start) >= cutoff;
        }),
      }))
      .sort((a, b) => b.runs.length - a.runs.length)
      .slice(0, 6),
    keys,
  };
}

function useStyles(theme: Theme, compact: boolean) {
  return useMemo(() => {
    const c = theme.colors;
    return StyleSheet.create({
      pane: { flex: 1, backgroundColor: c.surface0 },
      content: { padding: compact ? 12 : 18, gap: 12, paddingBottom: 32 },
      toolbar: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, flexWrap: "wrap" as const, gap: 10 },
      heading: { color: c.foreground, fontSize: 20, fontWeight: "700" as const, letterSpacing: -0.3 },
      subtitle: { color: c.foregroundMuted, fontSize: 12, marginTop: 2 },
      section: { gap: 10, marginTop: 4 },
      sectionRow: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, flexWrap: "wrap" as const, gap: 8 },
      sectionTitle: { color: c.foreground, fontSize: 14, fontWeight: "600" as const },
      sectionHint: { color: c.foregroundMuted, fontSize: 11 },
      row: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 10 },
      card: {
        backgroundColor: c.surface1,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 14,
        padding: compact ? 12 : 15,
        gap: 10,
        flexGrow: 1,
        flexBasis: compact ? "100%" : 320,
        minWidth: 0,
      },
      cardWide: { flexBasis: compact ? "100%" : 520 },
      cardTitle: { color: c.foreground, fontSize: 13, fontWeight: "600" as const },
      cardSub: { color: c.foregroundMuted, fontSize: 11, lineHeight: 15 },
      cardHeader: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, flexWrap: "wrap" as const, gap: 8 },
      tile: {
        backgroundColor: c.surface1,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 12,
        padding: 12,
        gap: 4,
        flexGrow: 1,
        flexBasis: compact ? "47%" : 150,
        minWidth: 130,
      },
      tileTop: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6 },
      iconBadge: { width: 18, height: 18, borderRadius: 5, alignItems: "center" as const, justifyContent: "center" as const },
      tileLabel: { color: c.foregroundMuted, fontSize: 10, letterSpacing: 0.6, textTransform: "uppercase" as const, fontWeight: "600" as const },
      tileValue: { color: c.foreground, fontSize: 22, fontWeight: "700" as const, letterSpacing: -0.5, fontVariant: ["tabular-nums"] },
      tileDetail: { color: c.foregroundMuted, fontSize: 11, fontVariant: ["tabular-nums"], lineHeight: 15 },
      meterTrack: { height: 8, borderRadius: 4, backgroundColor: c.surface2, overflow: "hidden" as const },
      meterFill: { height: 8, borderRadius: 4 },
      meterLabels: { flexDirection: "row" as const, justifyContent: "space-between" as const },
      meterText: { color: c.foregroundMuted, fontSize: 10, fontVariant: ["tabular-nums"] },
      chipRow: { flexDirection: "row" as const, gap: 4, backgroundColor: c.surface2, borderRadius: 9, padding: 3 },
      chip: { paddingVertical: 5, paddingHorizontal: 9, borderRadius: 7 },
      chipActive: { backgroundColor: c.accent },
      chipText: { color: c.foregroundMuted, fontSize: 11, fontWeight: "600" as const },
      chipTextActive: { color: c.accentForeground },
      legend: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 10 },
      legendItem: { flexDirection: "row" as const, alignItems: "center" as const, gap: 5 },
      legendDot: { width: 7, height: 7, borderRadius: 2 },
      legendText: { color: c.foregroundMuted, fontSize: 10 },
      chartArea: { height: 128, flexDirection: "row" as const, alignItems: "flex-end" as const, gap: 2, marginTop: 2 },
      barTouch: { flex: 1, height: 128, justifyContent: "flex-end" as const, borderRadius: 4, paddingHorizontal: 1 },
      barTouchActive: { backgroundColor: withAlpha(c.accent, "16") },
      bar: { width: "100%" as const, justifyContent: "flex-end" as const, borderRadius: 3, overflow: "hidden" as const },
      axis: { flexDirection: "row" as const, gap: 2, marginTop: 2 },
      axisCell: { flex: 1, alignItems: "center" as const },
      axisText: { color: c.foregroundMuted, fontSize: 8 },
      chartDetail: { color: c.foregroundMuted, fontSize: 11, lineHeight: 16, fontVariant: ["tabular-nums"], minHeight: 32 },
      liveRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6 },
      liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.statusSuccess },
      chartBox: { height: 190, marginTop: 6 },
      chartAxisLabel: { position: "absolute" as const, width: 28, textAlign: "right" as const, color: c.foregroundMuted, fontSize: 8, fontVariant: ["tabular-nums"] },
      insightRow: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 6 },
      insightChip: { backgroundColor: c.surface2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
      insightText: { color: c.foregroundMuted, fontSize: 10, fontVariant: ["tabular-nums"] },
      insightStrong: { color: c.foreground, fontWeight: "600" as const },
      table: { gap: 0 },
      tableHeader: { flexDirection: "row" as const, gap: 6, paddingBottom: 5, borderBottomColor: c.border, borderBottomWidth: 1 },
      tableRow: { flexDirection: "row" as const, gap: 6, paddingVertical: 7, borderBottomColor: withAlpha(c.border, "88"), borderBottomWidth: 1, alignItems: "center" as const },
      tableLast: { borderBottomWidth: 0 },
      th: { color: c.foregroundMuted, fontSize: 9, fontWeight: "600" as const, letterSpacing: 0.4, textTransform: "uppercase" as const },
      cellStrong: { color: c.foreground, fontSize: 12, fontWeight: "500" as const },
      cellMuted: { color: c.foregroundMuted, fontSize: 10, marginTop: 1 },
      num: { textAlign: "right" as const, fontVariant: ["tabular-nums"], color: c.foreground, fontSize: 11 },
      numMuted: { textAlign: "right" as const, fontVariant: ["tabular-nums"], color: c.foregroundMuted, fontSize: 11 },
      shareTrack: { height: 3, borderRadius: 2, backgroundColor: c.surface2, marginTop: 4, overflow: "hidden" as const },
      shareFill: { height: 3, borderRadius: 2 },
      notice: { color: c.statusDanger, fontSize: 11, lineHeight: 16 },
      empty: { color: c.foregroundMuted, fontSize: 12, paddingVertical: 12 },
      statusDot: { width: 6, height: 6, borderRadius: 3 },
      progressTrack: { height: 5, borderRadius: 3, backgroundColor: c.surface2, overflow: "hidden" as const },
      progressFill: { height: 5, borderRadius: 3, backgroundColor: c.accent },
      scanRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
      scanText: { color: c.foregroundMuted, fontSize: 11, fontVariant: ["tabular-nums"] },
    });
  }, [theme, compact]);
}

type StylesValue = ReturnType<typeof useStyles>;

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  styles,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  styles: StylesValue;
}) {
  return (
    <View style={styles.chipRow}>
      {options.map((option) => (
        <Pressable key={String(option.value)} onPress={() => onChange(option.value)} style={[styles.chip, option.value === value && styles.chipActive]}>
          <Text style={[styles.chipText, option.value === value && styles.chipTextActive]}>{option.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Meter({ percent, color, styles }: { percent: number; color: string; styles: StylesValue }) {
  return (
    <View style={styles.meterTrack}>
      <View style={[styles.meterFill, { width: `${Math.max(0, Math.min(100, percent))}%` as `${number}%`, backgroundColor: color }]} />
    </View>
  );
}

function Tile({
  label,
  value,
  detail,
  color,
  icon,
  styles,
  theme,
}: {
  label: string;
  value: string;
  detail: string;
  color?: string;
  icon?: string;
  styles: StylesValue;
  theme: Theme;
}) {
  const tint = color ?? theme.colors.accent;
  return (
    <View style={styles.tile}>
      <View style={styles.tileTop}>
        {icon !== undefined ? (
          <View style={[styles.iconBadge, { backgroundColor: withAlpha(tint, "1c") }]}>
            <Icon name={icon} size={12} color={tint} />
          </View>
        ) : null}
        <Text style={styles.tileLabel}>{label}</Text>
      </View>
      <Text style={[styles.tileValue, color !== undefined && { color }]}>{value}</Text>
      <Text style={styles.tileDetail}>{detail}</Text>
    </View>
  );
}

function Segment({ x1, y1, x2, y2, color, width = 2 }: { x1: number; y1: number; x2: number; y2: number; color: string; width?: number }) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 0.5) return null;
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: x1 + (x2 - x1) / 2 - length / 2,
        top: y1 + (y2 - y1) / 2 - width / 2,
        width: length,
        height: width,
        borderRadius: width / 2,
        backgroundColor: color,
        transform: [{ rotate: `${angle}deg` }],
      }}
    />
  );
}

function HostTrend({ points, slots, styles, theme }: { points: HostStats["series"]; slots: number; styles: StylesValue; theme: Theme }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const height = 190;
  const padTop = 12;
  const padBottom = 18;
  const axisWidth = 30;
  const plotWidth = Math.max(1, width - axisWidth);
  const plotHeight = height - padTop - padBottom;
  const slotCount = Math.max(slots, points.length);
  const lead = Math.max(0, slotCount - points.length);
  const column = plotWidth / Math.max(1, slotCount);
  const x = (index: number) => axisWidth + (lead + index + 0.5) * column;
  const y = (value: number) => padTop + plotHeight - (Math.max(0, Math.min(100, value)) / 100) * plotHeight;
  const active = picked !== null && picked < points.length ? picked : points.length - 1;
  const activePoint = points[active];
  const hasTemp = points.some((point) => point.temperatureC !== null);
  const series = [
    { key: "cpu", label: "CPU", color: theme.colors.accent, fill: true, value: (point: HostStats["series"][number]) => point.cpuPercent },
    { key: "mem", label: "Memory", color: theme.colors.statusWarning, fill: true, value: (point: HostStats["series"][number]) => point.memoryPercent },
    { key: "temp", label: "Temp", color: theme.colors.statusDanger, fill: false, value: (point: HostStats["series"][number]) => point.temperatureC },
  ].filter((entry) => entry.key !== "temp" || hasTemp);
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.chartBox} onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}>
        {[0, 50, 100].map((tick) => (
          <View
            key={`grid-${tick}`}
            pointerEvents="none"
            style={{ position: "absolute", left: axisWidth, right: 0, top: y(tick), height: 1, backgroundColor: theme.colors.border, opacity: tick === 0 ? 1 : 0.5 }}
          />
        ))}
        {[0, 50, 100].map((tick) => (
          <Text key={`label-${tick}`} style={[styles.chartAxisLabel, { top: y(tick) - 5 }]}>{tick}%</Text>
        ))}
        {width > 0
          ? series
              .filter((entry) => entry.fill)
              .flatMap((entry) =>
                points.map((point, index) => {
                  const value = entry.value(point);
                  if (value === null || value <= 0) return null;
                  return (
                    <View
                      key={`area-${entry.key}-${index}`}
                      pointerEvents="none"
                      style={{
                        position: "absolute",
                        left: x(index) - column / 2,
                        width: Math.max(1, column + 0.5),
                        top: y(value),
                        height: padTop + plotHeight - y(value),
                        backgroundColor: withAlpha(entry.color, "1f"),
                      }}
                    />
                  );
                }),
              )
          : null}
        {width > 0
          ? series.flatMap((entry) =>
              points.slice(1).map((point, index) => {
                const previous = points[index];
                if (previous === undefined) return null;
                const from = entry.value(previous);
                const to = entry.value(point);
                if (from === null || to === null) return null;
                return <Segment key={`line-${entry.key}-${index}`} x1={x(index)} y1={y(from)} x2={x(index + 1)} y2={y(to)} color={entry.color} width={2} />;
              }),
            )
          : null}
        {width > 0 && activePoint !== undefined ? (
          <>
            <View
              pointerEvents="none"
              style={{ position: "absolute", left: x(active), top: padTop, width: 1, height: plotHeight, backgroundColor: withAlpha(theme.colors.foreground, "55") }}
            />
            {series.map((entry) => {
              const value = entry.value(activePoint);
              if (value === null) return null;
              return (
                <View
                  key={`dot-${entry.key}`}
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: x(active) - 4,
                    top: y(value) - 4,
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: entry.color,
                    borderWidth: 2,
                    borderColor: theme.colors.surface1,
                  }}
                />
              );
            })}
          </>
        ) : null}
        {width > 0
          ? points.map((point, index) => (
              <Pressable
                key={`pick-${point.at}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`${timeAt(point.at)} CPU ${point.cpuPercent.toFixed(0)} percent, memory ${point.memoryPercent.toFixed(0)} percent`}
                onPress={() => setPicked(index)}
                style={{ position: "absolute", left: x(index) - column / 2, top: padTop, width: Math.max(2, column), height: plotHeight }}
              />
            ))
          : null}
        {points.length === 0 ? <Text style={styles.empty}>Waiting for the first samples…</Text> : null}
      </View>
      <View style={styles.meterLabels}>
        <Text style={styles.axisText}>{points[0] === undefined ? "—" : timeAt(points[0].at)}</Text>
        {activePoint !== undefined ? <Text style={styles.axisText}>{timeAt(activePoint.at)}</Text> : null}
        <Text style={styles.axisText}>{points[points.length - 1] === undefined ? "—" : timeAt(points[points.length - 1]?.at ?? 0)}</Text>
      </View>
      <View style={styles.legend}>
        {series.map((entry) => {
          const value = activePoint === undefined ? null : entry.value(activePoint);
          const text = value === null ? "—" : entry.key === "temp" ? `${value.toFixed(0)}°C` : `${value.toFixed(0)}%`;
          return (
            <View key={entry.key} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: entry.color }]} />
              <Text style={styles.legendText}>{entry.label}</Text>
              <Text style={[styles.legendText, { color: theme.colors.foreground, fontWeight: "600" }]}>{text}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

interface BarPart {
  label: string;
  value: number;
  color: string;
}

interface BarDatum {
  key: string;
  label: string;
  parts: BarPart[];
  detail: string;
}

function StackedBars({ bars, styles }: { bars: BarDatum[]; styles: StylesValue }) {
  const [picked, setPicked] = useState<number | null>(null);
  const active = picked !== null && picked < bars.length ? picked : bars.length - 1;
  const selected = bars[active];
  const totals = bars.map((bar) => bar.parts.reduce((sum, part) => sum + part.value, 0));
  const max = Math.max(1, ...totals);
  const labelEvery = Math.max(1, Math.ceil(bars.length / 6));
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.chartArea}>
        {bars.map((bar, index) => {
          const total = totals[index] ?? 0;
          const height = total > 0 ? Math.max(2, (total / max) * 124) : 1;
          return (
            <Pressable
              key={bar.key}
              onPress={() => setPicked(index)}
              style={[styles.barTouch, index === active && styles.barTouchActive]}
            >
              <View style={[styles.bar, { height, backgroundColor: total > 0 ? undefined : withAlpha(styles.axisText.color, "22") }]}>
                {bar.parts
                  .slice()
                  .reverse()
                  .map((part) => (
                    <View
                      key={part.label}
                      style={{
                        height: total > 0 ? Math.max(1, (part.value / total) * height) : 1,
                        backgroundColor: part.color,
                      }}
                    />
                  ))}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.axis}>
        {bars.map((bar, index) => (
          <View key={bar.key} style={styles.axisCell}>
            <Text style={styles.axisText}>{index % labelEvery === 0 || index === bars.length - 1 ? bar.label : " "}</Text>
          </View>
        ))}
      </View>
      {selected !== undefined ? <Text style={styles.chartDetail}>{selected.detail}</Text> : null}
      <View style={styles.legend}>
        {[...new Map(bars.flatMap((bar) => bar.parts).map((part) => [part.label, part])).values()].map((part) => (
          <View key={part.label} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: part.color }]} />
            <Text style={styles.legendText}>{part.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function HostSection({ data, range, onRange, styles, theme }: { data: HostStats | null; range: keyof typeof RANGE_LABELS; onRange: (range: keyof typeof RANGE_LABELS) => void; styles: StylesValue; theme: Theme }) {
  if (data === null) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={styles.empty}>Reading host metrics…</Text>
      </View>
    );
  }
  const current = data.current;
  const root = data.disks[0];
  const up = data.host.uptimeSeconds;
  const upText = up > 86_400 ? `${(up / 86_400).toFixed(1)} d` : `${Math.max(1, Math.round(up / 3600))} h`;
  const cpuColor = levelColor(theme, current.cpuPercent);
  const memoryColor = levelColor(theme, current.memoryPercent);
  const tempColor = current.temperatureC === null ? theme.colors.foregroundMuted : levelColor(theme, current.temperatureC, "temperature");
  const diskColor = root === undefined ? theme.colors.foregroundMuted : levelColor(theme, root.usedPercent);
  const swapText = current.swapTotalBytes > 0 ? `swap ${bytes(current.swapUsedBytes)} of ${bytes(current.swapTotalBytes)}` : "no swap";
  const details: [string, string][] = [
    ["OS", `${data.host.platform} ${data.host.release}`],
    ["Architecture", data.host.arch],
    ["CPU", data.host.cpuModel],
    ["Cores", String(data.host.cores)],
    ["Load 1 / 5 / 15", `${current.load1.toFixed(2)} / ${current.load5.toFixed(2)} / ${current.load15.toFixed(2)}`],
    ["Uptime", upText],
    ["Swap", current.swapTotalBytes > 0 ? `${bytes(current.swapUsedBytes)} of ${bytes(current.swapTotalBytes)}` : "none"],
    ["Network", `↓ ${bytes(current.rxBytesPerSec)}/s · ↑ ${bytes(current.txBytesPerSec)}/s`],
  ];
  if (current.zfsArcBytes > 0) details.push(["ZFS ARC", `${bytes(current.zfsArcBytes)} · ${bytes(current.zfsArcReclaimableBytes)} reclaimable`]);
  return (
    <View style={styles.section}>
      <View style={styles.sectionRow}>
        <View>
          <Text style={styles.sectionTitle}>Live host</Text>
          <Text style={styles.sectionHint}>
            {data.host.hostname} · {data.host.platform} {data.host.release} · up {upText}
          </Text>
        </View>
        <Segmented
          value={range}
          options={(Object.keys(RANGE_LABELS) as (keyof typeof RANGE_LABELS)[]).map((key) => ({ value: key, label: RANGE_LABELS[key] }))}
          onChange={onRange}
          styles={styles}
        />
      </View>
      <View style={styles.row}>
        <Tile label="CPU" value={`${Math.round(current.cpuPercent)}%`} detail={`${data.host.cores} cores · load ${current.load1.toFixed(2)}`} color={cpuColor} icon="Cpu" styles={styles} theme={theme} />
        <Tile
          label="Memory"
          value={`${Math.round(current.memoryPercent)}%`}
          detail={`${bytes(current.memoryUsedBytes)} of ${bytes(current.memoryTotalBytes)} · ${swapText}${current.zfsArcBytes > 0 ? ` · ARC ${bytes(current.zfsArcBytes)}` : ""}`}
          color={memoryColor}
          icon="MemoryStick"
          styles={styles}
          theme={theme}
        />
        <Tile
          label="Temperature"
          value={current.temperatureC === null ? "—" : `${Math.round(current.temperatureC)}°C`}
          detail={current.temperatureLabel ?? "No CPU sensor exposed"}
          color={tempColor}
          icon="Thermometer"
          styles={styles}
          theme={theme}
        />
        <Tile
          label="Root disk"
          value={root === undefined ? "—" : `${Math.round(root.usedPercent)}%`}
          detail={root === undefined ? "No mount data" : `${bytes(root.freeBytes)} free of ${bytes(root.totalBytes)}`}
          color={diskColor}
          icon="HardDrive"
          styles={styles}
          theme={theme}
        />
      </View>
      <View style={styles.row}>
        <View style={[styles.card, styles.cardWide]}>
          <View style={styles.cardHeader}>
            <View style={styles.liveRow}>
              <View style={styles.liveDot} />
              <Text style={styles.cardTitle}>System history</Text>
              <Text style={styles.cardSub}>live · 2s</Text>
            </View>
            <Text style={styles.cardSub}>{data.host.cpuModel}</Text>
          </View>
          <HostTrend points={data.series} slots={HOST_BUCKETS[range]} styles={styles} theme={theme} />
          <View style={styles.meterLabels}>
            <Text style={styles.meterText}>↓ {bytes(current.rxBytesPerSec)}/s</Text>
            <Text style={styles.meterText}>↑ {bytes(current.txBytesPerSec)}/s</Text>
            <Text style={styles.meterText}>load {current.load1.toFixed(2)} / {current.load5.toFixed(2)} / {current.load15.toFixed(2)}</Text>
          </View>
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Top processes</Text>
          <Text style={styles.cardSub}>Ranked by CPU. Memory shown as system share.</Text>
          {data.processes.length === 0 ? <Text style={styles.empty}>No process data exposed.</Text> : null}
          {data.processes.slice(0, 6).map((process) => {
            const share = Math.min(100, process.cpuPercent / Math.max(1, data.host.cores));
            const cpuText = process.cpuPercent >= 100 ? `${(process.cpuPercent / 100).toFixed(1)} cores` : `${process.cpuPercent.toFixed(0)}% CPU`;
            return (
              <View key={process.pid} style={{ gap: 3 }}>
                <View style={styles.meterLabels}>
                  <Text numberOfLines={1} style={[styles.cellStrong, { flex: 1, marginRight: 8 }]}>{process.name}</Text>
                  <Text style={styles.meterText}>
                    {cpuText} · {bytes(process.rssBytes)} · {process.memoryPercent.toFixed(0)}% mem
                  </Text>
                </View>
                <Meter
                  percent={share}
                  color={share >= 50 ? theme.colors.statusDanger : share >= 15 ? theme.colors.statusWarning : theme.colors.accent}
                  styles={styles}
                />
              </View>
            );
          })}
        </View>
      </View>
      <View style={styles.row}>
        <View style={[styles.card, styles.cardWide]}>
          <Text style={styles.cardTitle}>Storage & swap</Text>
          <Text style={styles.cardSub}>{data.host.arch} · sampled {relative(new Date(current.at).toISOString())}</Text>
          {data.disks.length === 0 ? <Text style={styles.empty}>No mounted filesystems exposed.</Text> : null}
          {data.disks.map((disk) => (
            <View key={disk.label} style={{ gap: 4 }}>
              <View style={styles.meterLabels}>
                <Text style={styles.cellStrong}>{disk.label}</Text>
                <Text style={styles.meterText}>{Math.round(disk.usedPercent)}% · {bytes(disk.freeBytes)} free</Text>
              </View>
              <Meter percent={disk.usedPercent} color={levelColor(theme, disk.usedPercent)} styles={styles} />
            </View>
          ))}
          {current.swapTotalBytes > 0 ? (
            <View style={{ gap: 4, marginTop: 2 }}>
              <View style={styles.meterLabels}>
                <Text style={styles.cellStrong}>Swap</Text>
                <Text style={styles.meterText}>{bytes(current.swapUsedBytes)} of {bytes(current.swapTotalBytes)}</Text>
              </View>
              <Meter percent={(current.swapUsedBytes / current.swapTotalBytes) * 100} color={theme.colors.statusWarning} styles={styles} />
            </View>
          ) : null}
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Host details</Text>
          {details.map(([label, value]) => (
            <View key={label} style={styles.meterLabels}>
              <Text style={styles.meterText}>{label}</Text>
              <Text numberOfLines={1} style={[styles.cellStrong, { flex: 1, textAlign: "right", marginLeft: 8 }]}>{value}</Text>
            </View>
          ))}
          {current.zfsArcBytes > 0 ? <Text style={styles.cardSub}>Memory excludes reclaimable ZFS ARC.</Text> : null}
        </View>
      </View>
    </View>
  );
}

function UsageSection({ data, days, onDays, styles, theme }: { data: UsageStats | null; days: number; onDays: (days: number) => void; styles: StylesValue; theme: Theme }) {
  const [metric, setMetric] = useState<"tokens" | "cost" | "requests">(state.chartMetric);
  if (data === null) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={styles.empty}>Reading agent session history…</Text>
      </View>
    );
  }
  const totals = data.totals;
  const usageBars: BarDatum[] = data.days.map((day) => {
    const detail = `${dayLabel(day.date, true)} · ${compact(day.tokens)} tokens · ${compact(day.requests)} requests · ${money(day.costUsd)} · ${hours(day.agentMs)} active · ${day.sessions} sessions`;
    if (metric === "cost") return { key: day.date, label: dayLabel(day.date), parts: [{ label: "Cost", value: day.costUsd, color: theme.colors.statusWarning }], detail };
    if (metric === "requests") return { key: day.date, label: dayLabel(day.date), parts: [{ label: "Requests", value: day.requests, color: theme.colors.statusSuccess }], detail };
    return {
      key: day.date,
      label: dayLabel(day.date),
      parts: [
        { label: "Input", value: day.input, color: theme.colors.accent },
        { label: "Output", value: day.output, color: theme.colors.statusSuccess },
        { label: "Cache read", value: day.cacheRead, color: theme.colors.statusWarning },
        { label: "Cache write", value: day.cacheWrite, color: theme.colors.foregroundMuted },
      ],
      detail,
    };
  });
  const hourBars: BarDatum[] = data.days.map((day) => ({
    key: day.date,
    label: dayLabel(day.date),
    parts: [{ label: "Agent hours", value: day.agentMs, color: theme.colors.accent }],
    detail: `${dayLabel(day.date, true)} · ${hours(day.agentMs)} active · ${hours(day.modelMs)} model time · ${compact(day.requests)} requests · ${day.sessions} sessions`,
  }));
  const bestDay = [...data.days].sort((a, b) => b.tokens - a.tokens)[0];
  const dayCount = Math.max(1, data.days.length);
  const peakAgentMs = Math.max(0, ...data.days.map((day) => day.agentMs));
  const priorWeek = data.days.slice(-14, -7).reduce((sum, day) => sum + day.tokens, 0);
  const lastWeek = data.days.slice(-7).reduce((sum, day) => sum + day.tokens, 0);
  const weekDelta = priorWeek > 0 ? ((lastWeek - priorWeek) / priorWeek) * 100 : null;
  const changeMetric = (next: "tokens" | "cost" | "requests") => {
    state.chartMetric = next;
    setMetric(next);
  };
  return (
    <View style={styles.section}>
      <View style={styles.sectionRow}>
        <View>
          <Text style={styles.sectionTitle}>Agents & tokens</Text>
          <Text style={styles.sectionHint}>Pi and Oh-My-Pi session logs · {data.timezone} · {data.scannedFiles} logs scanned</Text>
        </View>
        <Segmented
          value={days}
          options={USAGE_RANGES.map((value) => ({ value, label: value === 0 ? "All" : value === 1 ? "Today" : `${value}d` }))}
          onChange={onDays}
          styles={styles}
        />
      </View>
      {data.scanning ? (
        <View style={styles.card}>
          <View style={styles.scanRow}>
            <ActivityIndicator color={theme.colors.accent} size="small" />
            <Text style={styles.scanText}>Scanning session logs… {data.scanProgress}%</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.max(2, data.scanProgress)}%` as `${number}%` }]} />
          </View>
        </View>
      ) : null}
      <View style={styles.row}>
        <Tile label="Tokens" value={compact(totals.tokens)} detail={`${compact(totals.input)} in · ${compact(totals.output)} out`} icon="Coins" styles={styles} theme={theme} />
        <Tile label="Cache hit" value={`${totals.cacheHitRatio.toFixed(0)}%`} detail={`${compact(totals.cacheRead)} read · ${compact(totals.cacheWrite)} written`} icon="Database" styles={styles} theme={theme} color={totals.cacheHitRatio >= 70 ? theme.colors.statusSuccess : theme.colors.statusWarning} />
        <Tile label="Agent hours" value={hours(totals.agentMs)} detail={`${hours(totals.modelMs)} model time · ${totals.sessions} sessions`} icon="Bot" styles={styles} theme={theme} />
        <Tile label="Requests" value={compact(totals.requests)} detail={`${data.models.length} models · ${data.projects.length} projects`} icon="Activity" styles={styles} theme={theme} />
        {totals.costUsd > 0 ? <Tile label="Reported cost" value={money(totals.costUsd)} detail="From session usage records" icon="CircleDollarSign" styles={styles} theme={theme} /> : null}
        {bestDay !== undefined && bestDay.tokens > 0 ? <Tile label="Busiest day" value={compact(bestDay.tokens)} detail={dayLabel(bestDay.date, true)} icon="CalendarDays" styles={styles} theme={theme} /> : null}
      </View>
      <View style={styles.insightRow}>
        <View style={styles.insightChip}><Text style={styles.insightText}>≈ <Text style={styles.insightStrong}>{compact(totals.tokens / dayCount)}</Text> tokens/day</Text></View>
        {totals.costUsd > 0 ? <View style={styles.insightChip}><Text style={styles.insightText}>≈ <Text style={styles.insightStrong}>{money(totals.costUsd / dayCount)}</Text>/day</Text></View> : null}
        <View style={styles.insightChip}><Text style={styles.insightText}>Peak <Text style={styles.insightStrong}>{hours(peakAgentMs)}</Text> agent time</Text></View>
        {weekDelta !== null ? (
          <View style={styles.insightChip}>
            <Text style={styles.insightText}>
              <Text style={[styles.insightStrong, { color: weekDelta >= 0 ? theme.colors.statusSuccess : theme.colors.statusDanger }]}>{weekDelta >= 0 ? "↑" : "↓"} {Math.abs(weekDelta).toFixed(0)}%</Text> vs prior 7d
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.row}>
        <View style={[styles.card, styles.cardWide]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Daily usage</Text>
            <Segmented
              value={metric}
              options={[{ value: "tokens", label: "Tokens" }, { value: "cost", label: "Cost" }, { value: "requests", label: "Requests" }]}
              onChange={changeMetric}
              styles={styles}
            />
          </View>
          <Text style={styles.cardSub}>Tap a bar for that day. Tokens are split by input, output and prompt cache.</Text>
          {usageBars.length === 0 ? <Text style={styles.empty}>No sessions recorded yet.</Text> : <StackedBars bars={usageBars} styles={styles} />}
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Agent activity</Text>
          <Text style={styles.cardSub}>Wall-clock time agents were active, summed across parallel sessions.</Text>
          {hourBars.length === 0 ? <Text style={styles.empty}>No activity recorded yet.</Text> : <StackedBars bars={hourBars} styles={styles} />}
          <Text style={styles.cardSub}>Model time counts only model responses; agent time includes tool execution.</Text>
        </View>
      </View>
      <View style={styles.row}>
        <View style={[styles.card, styles.cardWide]}>
          <Text style={styles.cardTitle}>By model</Text>
          {data.models.length === 0 ? (
            <Text style={styles.empty}>No model usage in this range.</Text>
          ) : (
            <View style={styles.table}>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 2.4 }]}>Model</Text>
                <Text style={[styles.th, styles.num, { flex: 0.9 }]}>Tokens</Text>
                <Text style={[styles.th, styles.num, { flex: 0.8 }]}>Cache</Text>
                <Text style={[styles.th, styles.num, { flex: 0.8 }]}>Cost</Text>
                <Text style={[styles.th, styles.num, { flex: 0.8 }]}>Reqs</Text>
              </View>
              {data.models.slice(0, 10).map((model, index, list) => {
                const share = data.models[0]?.tokens ?? 0;
                return (
                  <View key={`${model.provider}-${model.model}`} style={[styles.tableRow, index === list.length - 1 && styles.tableLast]}>
                    <View style={{ flex: 2.4 }}>
                      <Text numberOfLines={1} style={styles.cellStrong}>{model.model}</Text>
                      <Text numberOfLines={1} style={styles.cellMuted}>{model.provider}</Text>
                      <Text numberOfLines={1} style={styles.cellMuted}>{compact(model.cacheWarmRequests)} warm · {compact(model.cacheColdRequests)} cold</Text>
                      <View style={styles.shareTrack}>
                        <View style={[styles.shareFill, { width: `${share > 0 ? (model.tokens / share) * 100 : 0}%` as `${number}%`, backgroundColor: theme.colors.accent }]} />
                      </View>
                    </View>
                    <Text style={[styles.num, { flex: 0.9 }]}>{compact(model.tokens)}</Text>
                    <Text style={[styles.num, { flex: 0.8 }]}>{model.cacheHitRatio.toFixed(0)}%</Text>
                    <Text style={[styles.numMuted, { flex: 0.8 }]}>{money(model.costUsd)}</Text>
                    <Text style={[styles.numMuted, { flex: 0.8 }]}>{compact(model.requests)}</Text>
                  </View>
                );
              })}
            </View>
          )}
          {data.models.length > 0 ? <Text style={styles.cardSub}>Warm means cache-read tokens were reported; cold means prompt tokens were reported with no cache read. Cache % is token-weighted.</Text> : null}
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>By project</Text>
          {data.projects.length === 0 ? (
            <Text style={styles.empty}>No projects in this range.</Text>
          ) : (
            data.projects.slice(0, 6).map((project) => (
              <View key={project.project} style={{ gap: 3 }}>
                <View style={styles.meterLabels}>
                  <Text numberOfLines={1} style={[styles.cellStrong, { flex: 1, marginRight: 8 }]}>{project.project.replace(/^\/home\/[^/]+\//, "~/")}</Text>
                  <Text style={styles.numMuted}>{compact(project.tokens)}</Text>
                </View>
                <View style={styles.meterLabels}>
                  <Text style={styles.meterText}>{hours(project.agentMs)} · {project.sessions} sessions · {project.cacheHitRatio.toFixed(0)}% cache</Text>
                  <Text style={styles.meterText}>{money(project.costUsd)}</Text>
                </View>
              </View>
            ))
          )}
        </View>
      </View>
    </View>
  );
}

function ScheduledSection({
  data,
  scheduleData,
  days,
  onDays,
  styles,
  theme,
}: {
  data: JobStats | null;
  scheduleData: ReturnType<typeof schedulesInRange>;
  days: number;
  onDays: (days: number) => void;
  styles: StylesValue;
  theme: Theme;
}) {
  if (data === null) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={styles.empty}>Reading run history…</Text>
      </View>
    );
  }
  const jobBars: BarDatum[] = data.days.map((day) => ({
    key: day.date,
    label: dayLabel(day.date),
    parts: [
      { label: "Succeeded", value: Math.max(0, day.runs - day.failures), color: theme.colors.statusSuccess },
      { label: "Failed", value: day.failures, color: theme.colors.statusDanger },
    ],
    detail: `${dayLabel(day.date, true)} · ${day.runs} runs · ${day.failures} failed · ${runTime(day.durationMs)} compute`,
  }));
  const agentBars: BarDatum[] = scheduleData.days.map((day) => ({
    key: day.date,
    label: dayLabel(day.date),
    parts: [
      { label: "Succeeded", value: Math.max(0, day.runs - day.failures), color: theme.colors.accent },
      { label: "Failed", value: day.failures, color: theme.colors.statusDanger },
    ],
    detail: `${dayLabel(day.date, true)} · ${day.runs} agent runs · ${day.failures} failed · ${runTime(day.durationMs)} compute`,
  }));
  const next = [...data.jobs].filter((job) => job.nextRunAt !== null).sort((a, b) => Date.parse(a.nextRunAt ?? "") - Date.parse(b.nextRunAt ?? ""))[0];
  return (
    <View style={styles.section}>
      <View style={styles.sectionRow}>
        <View>
          <Text style={styles.sectionTitle}>Scheduled work</Text>
          <Text style={styles.sectionHint}>
            {data.totals.enabled} of {data.totals.jobs} shell jobs armed · {scheduleData.active} agent schedules active · history keeps 200 runs per job
          </Text>
        </View>
        <Segmented
          value={days}
          options={JOB_RANGES.map((value) => ({ value, label: `${value}d` }))}
          onChange={onDays}
          styles={styles}
        />
      </View>
      <View style={styles.row}>
        <Tile label="Shell runs" value={compact(data.totals.runs)} detail={`${data.totals.failures} failed · ${data.totals.running} running`} icon="PlayCircle" styles={styles} theme={theme} />
        <Tile
          label="Success"
          value={`${data.totals.successRate.toFixed(0)}%`}
          detail={`avg ${runTime(data.totals.avgDurationMs)}`}
          color={data.totals.successRate >= 95 ? theme.colors.statusSuccess : data.totals.successRate >= 80 ? theme.colors.statusWarning : theme.colors.statusDanger}
          icon="CheckCircle2"
          styles={styles}
          theme={theme}
        />
        <Tile label="Compute" value={runTime(data.totals.durationMs)} detail="Total shell execution time" icon="Timer" styles={styles} theme={theme} />
        <Tile label="Agent runs" value={compact(scheduleData.runs)} detail={`${scheduleData.failures} failed · ${scheduleData.failing} schedules failing`} icon="CalendarClock" styles={styles} theme={theme} />
        <Tile label="Next run" value={next === undefined ? "—" : nextAt(next.nextRunAt)} detail={next?.name ?? "Nothing armed"} icon="Clock" styles={styles} theme={theme} />
      </View>
      <View style={styles.row}>
        <View style={[styles.card, styles.cardWide]}>
          <Text style={styles.cardTitle}>Shell job runs</Text>
          <Text style={styles.cardSub}>Cron-triggered command executions from this extension.</Text>
          <StackedBars bars={jobBars} styles={styles} />
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Agent schedule runs</Text>
          <Text style={styles.cardSub}>Paseo agent sessions launched by schedules.</Text>
          <StackedBars bars={agentBars} styles={styles} />
        </View>
      </View>
      <View style={styles.row}>
        <View style={[styles.card, styles.cardWide]}>
          <Text style={styles.cardTitle}>Shell jobs</Text>
          {data.jobs.length === 0 ? (
            <Text style={styles.empty}>No shell jobs yet.</Text>
          ) : (
            <View style={styles.table}>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 2.4 }]}>Job</Text>
                <Text style={[styles.th, styles.num, { flex: 0.7 }]}>Runs</Text>
                <Text style={[styles.th, styles.num, { flex: 0.7 }]}>Fail</Text>
                <Text style={[styles.th, styles.num, { flex: 0.9 }]}>Avg</Text>
                <Text style={[styles.th, styles.num, { flex: 1.3 }]}>Last</Text>
                <Text style={[styles.th, styles.num, { flex: 1.5 }]}>Next</Text>
              </View>
              {data.jobs.slice(0, 8).map((job, index, list) => {
                const tone = job.failures > 0 || (job.lastExitCode !== null && job.lastExitCode !== 0)
                  ? theme.colors.statusDanger
                  : job.running
                    ? theme.colors.accent
                    : job.enabled
                      ? theme.colors.statusSuccess
                      : theme.colors.foregroundMuted;
                return (
                  <View key={job.id} style={[styles.tableRow, index === list.length - 1 && styles.tableLast]}>
                    <View style={{ flex: 2.4, flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <View style={[styles.statusDot, { backgroundColor: tone }]} />
                      <Text numberOfLines={1} style={[styles.cellStrong, { flex: 1 }]}>{job.name}</Text>
                    </View>
                    <Text style={[styles.num, { flex: 0.7 }]}>{job.runs}</Text>
                    <Text style={[job.failures > 0 ? styles.num : styles.numMuted, { flex: 0.7, color: job.failures > 0 ? theme.colors.statusDanger : undefined }]}>{job.failures}</Text>
                    <Text style={[styles.numMuted, { flex: 0.9 }]}>{runTime(job.avgDurationMs)}</Text>
                    <Text style={[styles.numMuted, { flex: 1.3 }]}>{relative(job.lastRunAt)}</Text>
                    <Text style={[styles.numMuted, { flex: 1.5 }]}>{nextAt(job.nextRunAt)}</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Agent schedules</Text>
          {scheduleData.rows.length === 0 ? (
            <Text style={styles.empty}>No scheduled agents.</Text>
          ) : (
            scheduleData.rows.map((row) => {
              const failed = row.schedule.runs[0]?.status === "failed";
              return (
                <View key={row.schedule.id} style={{ gap: 2 }}>
                  <View style={styles.meterLabels}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                      <View style={[styles.statusDot, { backgroundColor: failed ? theme.colors.statusDanger : row.schedule.status === "active" ? theme.colors.statusSuccess : theme.colors.foregroundMuted }]} />
                      <Text numberOfLines={1} style={[styles.cellStrong, { flex: 1 }]}>{row.schedule.name}</Text>
                    </View>
                    <Text style={styles.numMuted}>{row.runs.length} runs</Text>
                  </View>
                  <View style={styles.meterLabels}>
                    <Text style={styles.meterText}>{row.schedule.cadence.description} · {row.schedule.status}</Text>
                    <Text style={styles.meterText}>{row.schedule.nextRunAt === null ? "—" : nextAt(row.schedule.nextRunAt)}</Text>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </View>
    </View>
  );
}

export function StatsPane(props: StatsPaneProps) {
  const styles = useStyles(props.theme, props.layout.compact);
  const loadHost = useRpc(hostStats);
  const loadUsage = useRpc(usageStats);
  const loadJobs = useRpc(jobStats);
  const [hostRange, setHostRange] = useState(state.hostRange);
  const [usageDays, setUsageDays] = useState(state.usageDays);
  const [jobDays, setJobDays] = useState(state.jobDays);
  const [host, setHost] = useState<HostStats | null>(null);
  const [usage, setUsage] = useState<UsageStats | null>(null);
  const [jobs, setJobs] = useState<JobStats | null>(null);
  const [hostError, setHostError] = useState<string | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [jobsError, setJobsError] = useState<string | null>(null);

  useEffect(function pollHost() {
    if (!props.active) return;
    let stopped = false;
    async function load() {
      try {
        const next = await loadHost({ range: hostRange });
        if (!stopped) {
          setHost(next);
          setHostError(null);
        }
      } catch (error) {
        if (!stopped) setHostError(errorText(error));
      }
    }
    void load();
    const timer = setInterval(function tick() {
      void load();
    }, 3_000);
    return function cleanup() {
      stopped = true;
      clearInterval(timer);
    };
  }, [props.active, loadHost, hostRange]);

  useEffect(function pollUsage() {
    if (!props.active) return;
    let stopped = false;
    async function load() {
      try {
        const next = await loadUsage({ days: usageDays });
        if (!stopped) {
          setUsage(next);
          setUsageError(null);
        }
      } catch (error) {
        if (!stopped) setUsageError(errorText(error));
      }
    }
    void load();
    const timer = setInterval(function tick() {
      void load();
    }, usage?.scanning ? 1_500 : 60_000);
    return function cleanup() {
      stopped = true;
      clearInterval(timer);
    };
  }, [props.active, loadUsage, usageDays, usage?.scanning]);

  useEffect(function pollJobs() {
    if (!props.active) return;
    let stopped = false;
    async function load() {
      try {
        const next = await loadJobs({ days: jobDays });
        if (!stopped) {
          setJobs(next);
          setJobsError(null);
        }
      } catch (error) {
        if (!stopped) setJobsError(errorText(error));
      }
    }
    void load();
    const timer = setInterval(function tick() {
      void load();
    }, 30_000);
    return function cleanup() {
      stopped = true;
      clearInterval(timer);
    };
  }, [props.active, loadJobs, jobDays]);

  const scheduleData = useMemo(
    function computeSchedules() {
      return schedulesInRange(props.schedules, jobDays);
    },
    [props.schedules, jobDays],
  );

  const changeHostRange = (range: keyof typeof RANGE_LABELS) => {
    state.hostRange = range;
    setHostRange(range);
  };
  const changeUsageDays = (days: number) => {
    state.usageDays = days;
    setUsageDays(days);
  };
  const changeJobDays = (days: number) => {
    state.jobDays = days;
    setJobDays(days);
  };

  return (
    <ScrollView style={styles.pane} contentContainerStyle={styles.content}>
      <View style={styles.toolbar}>
        <View>
          <Text style={styles.heading}>Statistics</Text>
          <Text style={styles.subtitle}>Machine load, agent spend and the scheduler at a glance.</Text>
        </View>
        {hostError !== null ? <Text style={styles.notice}>Host metrics: {hostError}</Text> : null}
      </View>

      <HostSection data={host} range={hostRange} onRange={changeHostRange} styles={styles} theme={props.theme} />

      {usageError !== null ? <Text style={styles.notice}>Usage: {usageError}</Text> : null}
      <UsageSection data={usage} days={usageDays} onDays={changeUsageDays} styles={styles} theme={props.theme} />

      {jobsError !== null ? <Text style={styles.notice}>Jobs: {jobsError}</Text> : null}
      <ScheduledSection data={jobs} scheduleData={scheduleData} days={jobDays} onDays={changeJobDays} styles={styles} theme={props.theme} />
    </ScrollView>
  );
}
