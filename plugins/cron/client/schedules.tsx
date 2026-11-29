import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import type { AgentSchedule } from "../shared/schedules";
import {
  deleteSchedule,
  pauseSchedule,
  resumeSchedule,
  runScheduleOnce,
} from "../shared/schedules";
import type { Notice, Styles, Tone } from "./jobs";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function time(iso: string | null): string {
  if (iso === null) return "never";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export function scheduleStatus(schedule: AgentSchedule): { label: string; tone: Tone } {
  const last = schedule.runs[0];
  if (last?.status === "failed") return { label: "Failed", tone: "danger" };
  if (last?.status === "running") return { label: "Running", tone: "accent" };
  if (schedule.status === "paused") return { label: "Paused", tone: "muted" };
  if (schedule.status === "completed") return { label: "Completed", tone: "muted" };
  return { label: "Active", tone: "muted" };
}

function Action({
  styles,
  label,
  onPress,
  disabled,
  kind = "ghost",
}: {
  styles: Styles;
  label: string;
  onPress: () => void;
  disabled: boolean;
  kind?: "primary" | "ghost" | "danger";
}) {
  const frame = kind === "primary" ? styles.button : kind === "ghost" ? styles.ghostButton : styles.dangerButton;
  const text =
    kind === "primary" ? styles.buttonLabel : kind === "ghost" ? styles.ghostButtonLabel : styles.dangerButtonLabel;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [frame, disabled ? styles.disabled : null, pressed ? styles.rowPressed : null]}
    >
      <Text style={text}>{label}</Text>
    </Pressable>
  );
}

export function ScheduleRow({
  styles,
  schedule,
  selected,
  onPress,
}: {
  styles: Styles;
  schedule: AgentSchedule;
  selected: boolean;
  onPress: () => void;
}) {
  const status = scheduleStatus(schedule);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${schedule.name}, agent schedule, ${status.label}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, selected ? styles.rowSelected : null, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.rowTop}>
        <Text style={styles.rowName} numberOfLines={1}>
          {schedule.name}
        </Text>
        <Text style={styles.rowLine}>Agent</Text>
        <Pill styles={styles} label={status.label} tone={status.tone} />
      </View>
      <Text style={styles.rowLine} numberOfLines={1}>
        {schedule.cadence.description}
      </Text>
      <Text style={styles.rowLine} numberOfLines={1}>
        Next {time(schedule.nextRunAt)} · Last {time(schedule.lastRunAt)}
      </Text>
    </Pressable>
  );
}

function Pill({ styles, label, tone }: { styles: Styles; label: string; tone: Tone }) {
  const frame = tone === "danger" ? styles.pillDanger : tone === "accent" ? styles.pillAccent : styles.pillMuted;
  const text = tone === "danger" ? styles.textDanger : tone === "accent" ? styles.textAccent : styles.textMuted;
  return (
    <View style={[styles.pill, frame]}>
      <Text style={[styles.pillText, text]}>{label}</Text>
    </View>
  );
}

export function ScheduleDetail({
  styles,
  schedule,
  compact,
  foreground,
  onBack,
  onEdit,
  onChanged,
  onDeleted,
  onNotice,
}: {
  styles: Styles;
  schedule: AgentSchedule;
  compact: boolean;
  foreground: string;
  onBack: () => void;
  onEdit: () => void;
  onChanged: (schedule: AgentSchedule) => void;
  onDeleted: () => void;
  onNotice: (notice: Notice) => void;
}) {
  const runOnce = useRpc(runScheduleOnce);
  const pause = useRpc(pauseSchedule);
  const resume = useRpc(resumeSchedule);
  const remove = useRpc(deleteSchedule);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const status = scheduleStatus(schedule);

  async function act(work: () => Promise<void>, failure: string): Promise<void> {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      onNotice({ tone: "danger", text: `${failure}: ${errorText(error)}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.pane} contentContainerStyle={styles.paneContent}>
      <View style={styles.rowTop}>
        {compact ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back to the list" onPress={onBack} style={styles.iconButton}>
            <Icon name="ArrowLeft" size={18} color={foreground} />
          </Pressable>
        ) : null}
        <Text style={[styles.heading, { flex: 1 }]}>{schedule.name}</Text>
        <Pill styles={styles} label={status.label} tone={status.tone} />
      </View>

      <View style={styles.actions}>
        <Action
          styles={styles}
          label="Run once"
          kind="primary"
          disabled={busy}
          onPress={() =>
            void act(async function run() {
              onChanged(await runOnce({ id: schedule.id }));
              onNotice({ tone: "info", text: `Started one run of "${schedule.name}".` });
            }, "Could not run the schedule")
          }
        />
        <Action
          styles={styles}
          label={schedule.status === "paused" ? "Resume" : "Pause"}
          disabled={busy}
          onPress={() =>
            void act(async function toggle() {
              onChanged(
                schedule.status === "paused"
                  ? await resume({ id: schedule.id })
                  : await pause({ id: schedule.id }),
              );
            }, "Could not change the schedule")
          }
        />
        <Action styles={styles} label="Edit" disabled={busy} onPress={onEdit} />
        {confirmDelete ? (
          <>
            <Action
              styles={styles}
              label="Confirm delete"
              kind="danger"
              disabled={busy}
              onPress={() =>
                void act(async function destroy() {
                  await remove({ id: schedule.id });
                  onDeleted();
                }, "Could not delete the schedule")
              }
            />
            <Action styles={styles} label="Keep" disabled={busy} onPress={() => setConfirmDelete(false)} />
          </>
        ) : (
          <Action styles={styles} label="Delete" kind="danger" disabled={busy} onPress={() => setConfirmDelete(true)} />
        )}
      </View>

      <View style={{ gap: 6 }}>
        <Text style={styles.sectionTitle}>Schedule</Text>
        <Text style={styles.textBody}>{schedule.cadence.description}</Text>
        {schedule.cadence.type === "cron" ? (
          <Text style={[styles.textBody, styles.textMuted]}>
            {schedule.cadence.expression}
            {schedule.cadence.timezone === null ? "" : ` · ${schedule.cadence.timezone}`}
          </Text>
        ) : null}
        <Text style={[styles.textBody, styles.textMuted]}>Next {time(schedule.nextRunAt)}</Text>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={styles.sectionTitle}>Prompt</Text>
        <Text style={styles.code} selectable>
          {schedule.prompt}
        </Text>
      </View>

      <View style={styles.facts}>
        <View style={styles.fact}>
          <Text style={styles.label}>Provider</Text>
          <Text style={styles.factValue}>{schedule.provider}</Text>
        </View>
        <View style={styles.fact}>
          <Text style={styles.label}>Working directory</Text>
          <Text style={styles.factValue}>{schedule.cwd}</Text>
        </View>
        <View style={styles.fact}>
          <Text style={styles.label}>Created</Text>
          <Text style={styles.factValue}>{time(schedule.createdAt)}</Text>
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={styles.sectionTitle}>Recent runs</Text>
        {schedule.runs.length === 0 ? (
          <Text style={[styles.textBody, styles.textMuted]}>Nothing recorded yet.</Text>
        ) : (
          schedule.runs.map((run) => (
            <View key={run.id} style={{ gap: 2, paddingBottom: 6 }}>
              <View style={styles.runRow}>
                <Text style={styles.runTime}>{time(run.startedAt)}</Text>
                <Text style={[styles.runMeta, run.status === "failed" ? styles.textDanger : null]}>{run.status}</Text>
              </View>
              {run.output === null || run.output === "" ? null : (
                <Text style={[styles.code, styles.logText]} selectable>
                  {run.output}
                </Text>
              )}
              {run.error === null || run.error === "" ? null : (
                <Text style={[styles.textBody, styles.textDanger]}>{run.error}</Text>
              )}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}
