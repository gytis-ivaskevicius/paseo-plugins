import type { PaseoAgentListResult } from "@getpaseo/client";
import type { PluginHostSummary, PluginPopoverProps, ProjectRef } from "@getpaseo/plugin/client";
import {
  getPaseoClient,
  useHosts,
  usePaseo,
  useProject,
  useProjects,
} from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { openAgent, openArchivedWorkspace } from "./navigation";

const PAGE_SIZE = 100;

type HistoryEntry = PaseoAgentListResult["entries"][number];
type HistoryItem = { hostId: string; entry: HistoryEntry };
type HostPage = { nextCursor: string | null; hasMore: boolean };
type HistoryTab = "archived" | "recent" | "all";

const TABS: readonly { id: HistoryTab; label: string }[] = [
  { id: "archived", label: "Archived" },
  { id: "recent", label: "Recent" },
  { id: "all", label: "All" },
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function entryTime(entry: HistoryEntry): string | null {
  return entry.agent.archivedAt ?? entry.agent.lastUserMessageAt ?? entry.agent.updatedAt;
}

function entryTimestamp(entry: HistoryEntry): number {
  return Date.parse(entryTime(entry) ?? "") || 0;
}

function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return "";
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function matchesSearch(entry: HistoryEntry, query: string): boolean {
  if (!query) return true;
  return [
    entry.agent.title,
    entry.project.workspaceName,
    entry.project.projectName,
    entry.agent.cwd,
    entry.agent.provider,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(query.toLowerCase());
}

function openEntry(item: HistoryItem, close: () => void): void {
  close();
  if (item.entry.agent.archivedAt && item.entry.agent.workspaceId) {
    openArchivedWorkspace(item.hostId, item.entry.agent.workspaceId);
    return;
  }
  openAgent(item.hostId, item.entry.agent.id);
}

type PopoverMode = "history" | "new";

export function HistoryPopover(props: PluginPopoverProps) {
  return <PopoverContent {...props} initialMode="history" />;
}

export function NewWorkspacePopover(props: PluginPopoverProps) {
  return <PopoverContent {...props} initialMode="new" />;
}

function PopoverContent({
  theme,
  host,
  close,
  initialMode,
}: PluginPopoverProps & { initialMode: PopoverMode }) {
  const colors = theme.colors;
  const paseo = usePaseo();
  const hosts = useHosts();
  const [hostFilter, setHostFilter] = useState<string | "all">(host.id);
  const targetHosts =
    hostFilter === "all"
      ? hosts.filter((candidate) => candidate.status === "online")
      : hosts.filter((candidate) => candidate.serverId === hostFilter);
  const targetKey = targetHosts
    .map((candidate) => `${candidate.serverId}:${candidate.status}`)
    .join(",");
  const projects = useProjects({
    hosts: targetHosts.map((candidate) => candidate.serverId),
    orderBy: "displayName",
  });
  const [showProjects, setShowProjects] = useState(initialMode === "new");
  const [tab, setTab] = useState<HistoryTab>("archived");
  const [search, setSearch] = useState("");
  const [entries, setEntries] = useState<readonly HistoryItem[]>([]);
  const [pages, setPages] = useState<Readonly<Record<string, HostPage>>>({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (targetHosts.length === 0) {
      setEntries([]);
      setPages({});
      setLoading(false);
      setError(hostFilter === "all" ? "No online hosts." : null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void Promise.all(
      targetHosts.map(async (target) => {
        try {
          const result = await getPaseoClient(target.serverId).agents.list({
            filter: {
              includeArchived: true,
              includeBackground: false,
              includeInternal: false,
            },
            sort: [{ key: "updated_at", direction: "desc" }],
            page: { limit: PAGE_SIZE },
          });
          return {
            hostId: target.serverId,
            items: result.entries.map((entry) => ({ hostId: target.serverId, entry })),
            page: {
              nextCursor: result.pageInfo.nextCursor,
              hasMore: result.pageInfo.hasMore,
            },
          };
        } catch (caught) {
          return { hostId: target.serverId, error: errorMessage(caught) };
        }
      }),
    )
      .then((results) => {
        if (cancelled) return;
        setEntries(results.flatMap((result) => ("items" in result ? result.items : [])));
        setPages(
          Object.fromEntries(
            results.flatMap((result) =>
              "page" in result ? [[result.hostId, result.page]] : [],
            ),
          ),
        );
        const errors = results.flatMap((result) =>
          "error" in result ? [result.error] : [],
        );
        setError(errors.length > 0 ? errors.join(" · ") : null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, reloadKey]);

  const visibleEntries = useMemo(() => {
    const query = search.trim();
    return entries
      .filter(({ entry }) => {
        if (tab === "archived") return Boolean(entry.agent.archivedAt);
        if (tab === "recent") return !entry.agent.archivedAt;
        return true;
      })
      .filter(({ entry }) => matchesSearch(entry, query))
      .sort((left, right) => entryTimestamp(right.entry) - entryTimestamp(left.entry));
  }, [entries, search, tab]);

  const archivedCount = entries.filter(({ entry }) => entry.agent.archivedAt).length;
  const recentCount = entries.length - archivedCount;
  const hasMore = Object.values(pages).some((page) => page.hasMore);

  const loadMore = () => {
    if (loadingMore) return;
    const targets = targetHosts.flatMap((target) => {
      const page = pages[target.serverId];
      return page?.hasMore && page.nextCursor
        ? [{ serverId: target.serverId, cursor: page.nextCursor }]
        : [];
    });
    if (targets.length === 0) return;
    setLoadingMore(true);
    void Promise.all(
      targets.map(async (target) => {
        try {
          const result = await getPaseoClient(target.serverId).agents.list({
            filter: {
              includeArchived: true,
              includeBackground: false,
              includeInternal: false,
            },
            sort: [{ key: "updated_at", direction: "desc" }],
            page: { limit: PAGE_SIZE, cursor: target.cursor },
          });
          return {
            hostId: target.serverId,
            items: result.entries.map((entry) => ({ hostId: target.serverId, entry })),
            page: {
              nextCursor: result.pageInfo.nextCursor,
              hasMore: result.pageInfo.hasMore,
            },
          };
        } catch (caught) {
          return { hostId: target.serverId, error: errorMessage(caught) };
        }
      }),
    )
      .then((results) => {
        setEntries((current) => {
          const seen = new Set(
            current.map((item) => `${item.hostId}:${item.entry.agent.id}`),
          );
          return [
            ...current,
            ...results.flatMap((result) =>
              "items" in result
                ? result.items.filter(
                    (item) => !seen.has(`${item.hostId}:${item.entry.agent.id}`),
                  )
                : [],
            ),
          ];
        });
        setPages((current) => ({
          ...current,
          ...Object.fromEntries(
            results.flatMap((result) =>
              "page" in result ? [[result.hostId, result.page]] : [],
            ),
          ),
        }));
        const errors = results.flatMap((result) =>
          "error" in result ? [result.error] : [],
        );
        if (errors.length > 0) setError(errors.join(" · "));
      })
      .finally(() => setLoadingMore(false));
  };

  const emptyTitle = search
    ? "No matches"
    : tab === "archived"
      ? "No archived workspaces"
      : "Nothing here yet";
  const emptyHint = search
    ? hasMore
      ? "Load more history to search older items."
      : "Try a different search."
    : tab === "archived"
      ? "Archived workspaces will appear here."
      : "Start a workspace and it will show up here.";

  const hostLabel = (serverId: string) =>
    hosts.find((candidate) => candidate.serverId === serverId)?.label ?? serverId;

  return (
    <View style={styles.root}>
      {hosts.length > 1 ? (
        <View style={styles.hostRow}>
          <Text style={[styles.hostCaption, { color: colors.foregroundMuted }]}>Host</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.hostChips}
          >
            {hosts.map((candidate) => (
              <HostChip
                key={candidate.serverId}
                host={candidate}
                selected={hostFilter === candidate.serverId}
                colors={colors}
                onPress={() => setHostFilter(candidate.serverId)}
              />
            ))}
            <Pressable
              onPress={() => setHostFilter("all")}
              style={({ pressed }) => [
                styles.hostChip,
                {
                  backgroundColor: hostFilter === "all" ? colors.surface2 : "transparent",
                  borderColor: colors.border,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.hostChipText,
                  {
                    color: hostFilter === "all" ? colors.foreground : colors.foregroundMuted,
                  },
                ]}
              >
                All hosts
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      ) : null}

      {showProjects ? (
        <>
          <View style={styles.modeRow}>
            <Text style={[styles.modeTitle, { color: colors.foreground }]}>
              New workspace
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowProjects(false)}
              style={({ pressed }) => [styles.modeLink, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text style={[styles.modeLinkText, { color: colors.foregroundMuted }]}>
                History ›
              </Text>
            </Pressable>
          </View>
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {projects.length === 0 ? (
              <View style={styles.empty}>
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  No projects on this host
                </Text>
                <Text style={[styles.emptyText, { color: colors.foregroundMuted }]}>
                  Add one from Paseo's new-workspace screen.
                </Text>
              </View>
            ) : (
              projects.map((project) => (
                <ProjectRow
                  key={project.key}
                  projectRef={project}
                  colors={colors}
                  onPress={() => {
                    close();
                    paseo.projects.ref(project).open();
                  }}
                />
              ))
            )}
          </ScrollView>
        </>
      ) : (
        <>
          <View
            style={[
              styles.searchRow,
              { backgroundColor: colors.surface1, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.searchIcon, { color: colors.foregroundMuted }]}>⌕</Text>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search history"
              placeholderTextColor={colors.foregroundMuted}
              style={[styles.searchInput, { color: colors.foreground }]}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {search ? (
              <Pressable onPress={() => setSearch("")} style={styles.iconButton}>
                <Text style={[styles.iconText, { color: colors.foregroundMuted }]}>×</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => setReloadKey((key) => key + 1)}
                style={styles.iconButton}
                accessibilityLabel="Refresh history"
              >
                <Text style={[styles.iconText, { color: colors.foregroundMuted }]}>↻</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.tabsRow}>
            <View style={styles.tabs}>
              {TABS.map((item) => {
                const selected = tab === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setTab(item.id)}
                    style={({ pressed }) => [
                      styles.tab,
                      {
                        backgroundColor: selected ? colors.surface2 : "transparent",
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabLabel,
                        { color: selected ? colors.foreground : colors.foregroundMuted },
                      ]}
                    >
                      {item.label}
                    </Text>
                    {item.id === "archived" && archivedCount > 0 ? (
                      <Text style={[styles.tabCount, { color: colors.foregroundMuted }]}>
                        {archivedCount}
                        {hasMore ? "+" : ""}
                      </Text>
                    ) : null}
                    {item.id === "recent" && recentCount > 0 ? (
                      <Text style={[styles.tabCount, { color: colors.foregroundMuted }]}>
                        {recentCount}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowProjects(true)}
              style={({ pressed }) => [
                styles.newChip,
                {
                  borderColor: colors.border,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[styles.newChipText, { color: colors.accent }]}>+ New</Text>
              <Text style={[styles.chevron, { color: colors.foregroundMuted }]}>▾</Text>
            </Pressable>
          </View>

          {error ? (
            <View style={[styles.errorBox, { borderColor: colors.statusDanger }]}>
              <Text
                style={[styles.errorText, { color: colors.statusDanger }]}
                numberOfLines={3}
              >
                {error}
              </Text>
              <Pressable onPress={() => setReloadKey((key) => key + 1)}>
                <Text style={[styles.retryText, { color: colors.accent }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {loading && entries.length === 0 ? (
              <View style={styles.empty}>
                <ActivityIndicator color={colors.accent} />
              </View>
            ) : null}

            {!loading && visibleEntries.length === 0 ? (
              <View style={styles.empty}>
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  {emptyTitle}
                </Text>
                <Text style={[styles.emptyText, { color: colors.foregroundMuted }]}>
                  {emptyHint}
                </Text>
              </View>
            ) : null}

            {visibleEntries.map((item) => (
              <HistoryRow
                key={`${item.hostId}:${item.entry.agent.id}`}
                entry={item.entry}
                hostLabel={hostFilter === "all" ? hostLabel(item.hostId) : null}
                colors={colors}
                onPress={() => openEntry(item, close)}
              />
            ))}

            {hasMore ? (
              <Pressable
                onPress={loadMore}
                disabled={loadingMore}
                style={({ pressed }) => [
                  styles.loadMore,
                  { opacity: pressed || loadingMore ? 0.6 : 1 },
                ]}
              >
                <Text style={[styles.loadMoreText, { color: colors.foregroundMuted }]}>
                  {loadingMore ? "Loading…" : "Load older history"}
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </>
      )}
    </View>
  );
}

function HostChip({
  host,
  selected,
  colors,
  onPress,
}: {
  host: PluginHostSummary;
  selected: boolean;
  colors: PluginPopoverProps["theme"]["colors"];
  onPress: () => void;
}) {
  const offline = host.status !== "online";
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.hostChip,
        {
          backgroundColor: selected ? colors.surface2 : "transparent",
          borderColor: colors.border,
          opacity: pressed ? 0.7 : offline ? 0.5 : 1,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.hostChipText,
          { color: selected ? colors.foreground : colors.foregroundMuted },
        ]}
      >
        {host.label}
      </Text>
      {offline ? (
        <Text style={[styles.hostChipStatus, { color: colors.statusDanger }]}>offline</Text>
      ) : null}
    </Pressable>
  );
}

function ProjectRow({
  projectRef,
  colors,
  onPress,
}: {
  projectRef: ProjectRef;
  colors: PluginPopoverProps["theme"]["colors"];
  onPress: () => void;
}) {
  const project = useProject(projectRef);
  if (!project) return null;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.projectRow,
        { borderColor: colors.border, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      <Text numberOfLines={1} style={[styles.projectName, { color: colors.foreground }]}>
        {project.displayName}
      </Text>
      <Text numberOfLines={1} style={[styles.projectPath, { color: colors.foregroundMuted }]}>
        {project.rootPath}
      </Text>
    </Pressable>
  );
}

function HistoryRow({
  entry,
  hostLabel,
  colors,
  onPress,
}: {
  entry: HistoryEntry;
  hostLabel: string | null;
  colors: PluginPopoverProps["theme"]["colors"];
  onPress: () => void;
}) {
  const { agent, project } = entry;
  const archived = Boolean(agent.archivedAt);
  const title =
    agent.title?.trim() ||
    project.workspaceName?.trim() ||
    agent.cwd.split("/").filter(Boolean).pop() ||
    "Untitled session";
  const statusColor = archived
    ? colors.foregroundMuted
    : agent.status === "running"
      ? colors.statusSuccess
      : agent.status === "error"
        ? colors.statusDanger
        : agent.requiresAttention
          ? colors.statusWarning
          : colors.foregroundMuted;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.border, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      <View style={styles.rowLine}>
        <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
        <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>
        {archived ? (
          <Text
            style={[
              styles.archivedBadge,
              { color: colors.foregroundMuted, borderColor: colors.border },
            ]}
          >
            ARCHIVED
          </Text>
        ) : null}
      </View>
      <View style={styles.rowLine}>
        <Text numberOfLines={1} style={[styles.meta, { color: colors.foregroundMuted, flex: 1 }]}>
          {project.projectName}
          {hostLabel ? ` · ${hostLabel}` : ""}
        </Text>
        <Text style={[styles.time, { color: colors.foregroundMuted }]}>
          {archived ? "archived " : "used "}
          {relativeTime(entryTime(entry))}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { width: 320, maxWidth: "100%", gap: 7 },
  chevron: { fontSize: 9, opacity: 0.8 },
  modeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  modeTitle: { fontSize: 12, fontWeight: "600" },
  modeLink: { paddingVertical: 2 },
  modeLinkText: { fontSize: 10, fontWeight: "600" },
  projectRow: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 1,
  },
  projectName: { fontSize: 12, fontWeight: "600" },
  projectPath: { fontSize: 10 },
  hostRow: { gap: 4 },
  hostCaption: { fontSize: 10, fontWeight: "600", paddingHorizontal: 2 },
  hostChips: { gap: 4, paddingRight: 2 },
  hostChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 160,
  },
  hostChipText: { fontSize: 10, fontWeight: "600" },
  hostChipStatus: { fontSize: 8, fontWeight: "700" },
  searchRow: {
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    gap: 6,
  },
  searchIcon: { fontSize: 14 },
  searchInput: { flex: 1, fontSize: 12, paddingVertical: 0 },
  iconButton: { width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  iconText: { fontSize: 16, lineHeight: 18 },
  tabsRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 },
  tabs: { flexDirection: "row", gap: 4 },
  newChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  newChipText: { fontSize: 10, fontWeight: "600" },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  tabLabel: { fontSize: 11, fontWeight: "600" },
  tabCount: { fontSize: 10 },
  errorBox: { padding: 8, borderWidth: 1, borderRadius: 8, gap: 4 },
  errorText: { fontSize: 11 },
  retryText: { fontSize: 11, fontWeight: "600" },
  list: { maxHeight: 360 },
  empty: { paddingVertical: 22, alignItems: "center", gap: 5 },
  emptyTitle: { fontSize: 12, fontWeight: "600" },
  emptyText: { fontSize: 11, textAlign: "center", lineHeight: 15 },
  row: {
    paddingHorizontal: 2,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  rowLine: { flexDirection: "row", alignItems: "center", gap: 7 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  title: { flex: 1, fontSize: 12, fontWeight: "500" },
  archivedBadge: {
    fontSize: 8,
    fontWeight: "700",
    letterSpacing: 0.4,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  meta: { fontSize: 10 },
  time: { fontSize: 10, marginLeft: 8 },
  loadMore: { paddingVertical: 10, alignItems: "center" },
  loadMoreText: { fontSize: 11, fontWeight: "600" },
});
