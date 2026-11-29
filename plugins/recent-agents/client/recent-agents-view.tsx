import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { PluginSidebarViewProps, WorkspaceRef } from "@getpaseo/plugin/client";
import { useHosts, useWorkspaces } from "@getpaseo/plugin/client";
import { useCallback, useMemo } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";

import { RecentAgentRow } from "./recent-agent-row";

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { padding: 6, gap: 2 },
  emptyContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyTitle: { fontSize: 13 },
  sectionTitle: {
    paddingTop: 7,
    paddingBottom: 3,
    paddingHorizontal: 9,
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  divider: { height: 1, marginTop: 5, marginBottom: 3, marginHorizontal: 6 },
});

type Row =
  | { kind: "section"; key: string; title: string }
  | { kind: "divider"; key: string }
  | { kind: "workspace"; key: string; workspace: WorkspaceRef };

const GENERIC_HOST_LABELS = new Set(["server", "local", "localhost", "this device"]);

function timestamp(value: string | null): number {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function lastInteraction(workspace: PluginWorkspaceSnapshot): number {
  return Math.max(
    timestamp(workspace.lastPromptAt),
    timestamp(workspace.statusEnteredAt),
    timestamp(workspace.createdAt),
  );
}

function compareAgents(a: PluginWorkspaceSnapshot, b: PluginWorkspaceSnapshot): number {
  const running = Number(b.indicator === "running") - Number(a.indicator === "running");
  if (running !== 0) return running;

  const recency = lastInteraction(b) - lastInteraction(a);
  if (recency !== 0) return recency;

  return (
    a.projectDisplayName.localeCompare(b.projectDisplayName) ||
    (a.title ?? a.name).localeCompare(b.title ?? b.name) ||
    a.id.localeCompare(b.id)
  );
}

function isVisible(workspace: PluginWorkspaceSnapshot): boolean {
  return !workspace.background && workspace.archivingAt === null;
}

function isPinned(workspace: PluginWorkspaceSnapshot): boolean {
  return isVisible(workspace) && workspace.pinnedAt !== null;
}

function isUnpinned(workspace: PluginWorkspaceSnapshot): boolean {
  return isVisible(workspace) && workspace.pinnedAt === null;
}

function buildRows(pinned: readonly WorkspaceRef[], unpinned: readonly WorkspaceRef[]): Row[] {
  return [
    ...(pinned.length > 0
      ? [
          { kind: "section" as const, key: "pinned-title", title: "Pinned" },
          ...pinned.map((workspace) => ({
            kind: "workspace" as const,
            key: workspace.key,
            workspace,
          })),
        ]
      : []),
    ...(pinned.length > 0 && unpinned.length > 0
      ? [{ kind: "divider" as const, key: "pinned-divider" }]
      : []),
    ...unpinned.map((workspace) => ({
      kind: "workspace" as const,
      key: workspace.key,
      workspace,
    })),
  ];
}

export function RecentAgentsView({ theme, active, navigation }: PluginSidebarViewProps) {
  const pinned = useWorkspaces({ where: isPinned, orderBy: compareAgents });
  const unpinned = useWorkspaces({ where: isUnpinned, orderBy: compareAgents });
  const rows = buildRows(pinned, unpinned);
  const activeKey = active.workspace?.key ?? null;
  const hosts = useHosts();
  const hostLabels = useMemo(
    () =>
      hosts.length < 2
        ? new Map<string, string>()
        : new Map(
            hosts
              .filter((host) => !GENERIC_HOST_LABELS.has(host.label.trim().toLowerCase()))
              .map((host) => [host.serverId, host.label]),
          ),
    [hosts],
  );

  const renderItem = useCallback(
    ({ item }: { item: Row }) => {
      if (item.kind === "section") {
        return (
          <Text style={[styles.sectionTitle, { color: theme.colors.foregroundMuted }]}>
            {item.title}
          </Text>
        );
      }
      if (item.kind === "divider") {
        return <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />;
      }
      return (
        <RecentAgentRow
          workspaceRef={item.workspace}
          theme={theme}
          active={item.workspace.key === activeKey}
          hostLabel={hostLabels.get(item.workspace.hostId) ?? null}
          onOpen={navigation.openWorkspace}
        />
      );
    },
    [activeKey, hostLabels, navigation.openWorkspace, theme],
  );

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={[styles.content, rows.length === 0 && styles.emptyContent]}
      data={rows}
      keyExtractor={(item) => item.key}
      renderItem={renderItem}
      ListEmptyComponent={
        <Text style={[styles.emptyTitle, { color: theme.colors.foregroundMuted }]}>
          No open agents
        </Text>
      }
    />
  );
}
