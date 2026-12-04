import type { PluginSidebarViewProps, WorkspaceRef } from "@getpaseo/plugin/client";
import { useAgent, useAgents, useWorkspace } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { WorkspaceMenu } from "./workspace-menu";

type Theme = PluginSidebarViewProps["theme"];

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingVertical: 7,
    paddingLeft: 9,
    paddingRight: 4,
    borderRadius: 8,
  },
  body: { flex: 1, minWidth: 0 },
  title: { fontSize: 13, lineHeight: 18 },
  meta: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 3, minWidth: 0, flexShrink: 1 },
  projectItem: { flexShrink: 0, maxWidth: "68%" },
  metaText: { fontSize: 11, lineHeight: 16, flexShrink: 1 },
  metaSeparator: { fontSize: 11, lineHeight: 16, opacity: 0.6 },
  trailing: { flexDirection: "row", alignItems: "flex-start", gap: 2, flexShrink: 0 },
  statusSlot: { width: 18, height: 18, alignItems: "center", justifyContent: "center" },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusLabel: { fontSize: 10, lineHeight: 16, fontWeight: "500", flexShrink: 0 },
  menuButton: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
});

function isDark(theme: Theme): boolean {
  const hex = theme.colors.surface0.replace("#", "");
  const value = Number.parseInt(hex.length === 3 ? hex.replace(/./g, "$&$&") : hex, 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function RunningSpinner({ color }: { color: string }) {
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [spin]);

  return (
    <Animated.View
      style={{
        width: 14,
        height: 14,
        borderRadius: 7,
        borderWidth: 2,
        borderColor: color,
        borderTopColor: "transparent",
        transform: [
          {
            rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }),
          },
        ],
      }}
    />
  );
}

const STATUS_DOTS = {
  needs_input: { color: "statusWarning", label: "Needs input" },
  failed: { color: "statusDanger", label: "Failed" },
  attention: { color: "statusSuccess", label: null },
} as const;

type StatusKey = keyof typeof STATUS_DOTS;

function statusConfig(indicator: string) {
  return indicator in STATUS_DOTS ? STATUS_DOTS[indicator as StatusKey] : null;
}

function StatusIndicator({ theme, indicator }: { theme: Theme; indicator: string }) {
  if (indicator === "running") {
    return <RunningSpinner color={isDark(theme) ? "#5caaf6" : "#268ae0"} />;
  }
  const config = statusConfig(indicator);
  if (!config) return null;
  return (
    <View style={[styles.statusDot, { backgroundColor: theme.colors[config.color] }]} />
  );
}

function statusLabel(
  theme: Theme,
  indicator: string,
): { label: string; color: string } | null {
  const config = statusConfig(indicator);
  return config?.label
    ? { label: config.label, color: theme.colors[config.color] }
    : null;
}

interface MenuEventPoint {
  nativeEvent?: {
    pageX?: number;
    pageY?: number;
    clientX?: number;
    clientY?: number;
  };
  pageX?: number;
  pageY?: number;
  clientX?: number;
  clientY?: number;
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

function eventPoint(event: MenuEventPoint): { x: number; y: number } | null {
  const native = event.nativeEvent;
  const clientX = native?.clientX ?? event.clientX;
  const clientY = native?.clientY ?? event.clientY;
  if (typeof clientX === "number" && typeof clientY === "number") {
    return { x: clientX, y: clientY };
  }
  const pageX = native?.pageX ?? event.pageX;
  const pageY = native?.pageY ?? event.pageY;
  if (typeof pageX === "number" && typeof pageY === "number") {
    return { x: pageX, y: pageY };
  }
  return null;
}

function shortProjectName(name: string): string {
  return name.split("/").at(-1) ?? name;
}

const PROJECT_COLORS = [
  "#dc7079", "#c17dcc", "#788fce", "#4da4ce", "#4aa79b", "#68aa70", "#cb984f", "#d47799",
  "#b1816b", "#7c98a5", "#b5bf49", "#cbb044", "#d77d55", "#49a5af", "#9078ba", "#8aa85e",
  "#c7778d", "#61a096", "#8192b4", "#b684b5", "#5a9cac", "#8ba66d", "#cb9869", "#d27a7a",
];

function projectColor(name: string): string {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return PROJECT_COLORS[Math.abs(hash) % PROJECT_COLORS.length] ?? PROJECT_COLORS[0]!;
}

export function RecentAgentRow({
  workspaceRef,
  theme,
  active,
  hostLabel,
  onOpen,
}: {
  workspaceRef: WorkspaceRef;
  theme: Theme;
  active: boolean;
  hostLabel: string | null;
  onOpen: (ref: WorkspaceRef) => void;
}) {
  const workspace = useWorkspace(workspaceRef);
  const workspaceId = workspace?.id;
  const chatRefs = useAgents({
    where: (agent) =>
      agent.workspaceId === workspaceId && !agent.background && agent.title !== null,
    orderBy: ["createdAt", "asc"],
  });
  const latestChat = useAgent(chatRefs[0] ?? "");
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null);

  if (!workspace) return null;

  const openMenuAt = (event: MenuEventPoint, offsetY = 0) => {
    const point = eventPoint(event);
    setMenuAnchor(point ? { x: point.x, y: point.y + offsetY } : null);
    setMenuOpen(true);
  };

  const pinned = workspace.pinnedAt !== null;
  const title = workspace.title ?? latestChat?.title ?? workspace.name;
  const projectName = shortProjectName(workspace.projectDisplayName);
  const projectTint = projectColor(workspace.projectDisplayName);
  const branch = workspace.branch === "main" || workspace.branch === "master" ? null : workspace.branch;
  const status = statusLabel(theme, workspace.indicator);
  const muted = theme.colors.foregroundMuted;
  const accessibilityLabel = [
    title,
    workspace.projectDisplayName,
    workspace.branch,
    hostLabel,
    workspace.indicatorLabel,
    pinned ? "Pinned" : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: active }}
        onPress={() => onOpen(workspace.ref)}
        onLongPress={(event) => openMenuAt(event)}
        delayLongPress={350}
        {...(Platform.OS === "web"
          ? {
              // @ts-ignore - onContextMenu is web-only and not in RN types.
              onContextMenu: (event: MenuEventPoint) => {
                event.preventDefault?.();
                event.stopPropagation?.();
                openMenuAt(event);
              },
            }
          : null)}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: active
              ? theme.colors.surface2
              : pressed
                ? theme.colors.surface1
                : "transparent",
          },
        ]}
      >
        <View style={styles.body}>
          <Text numberOfLines={1} style={[styles.title, { color: theme.colors.foreground }]}>
            {title}
          </Text>
          <View style={styles.meta}>
            <View style={[styles.metaItem, styles.projectItem]}>
              <Icon name="Folder" size={11} color={projectTint} />
              <Text numberOfLines={1} style={[styles.metaText, { color: projectTint }]}>
                {projectName}
              </Text>
            </View>
            {branch ? (
              <>
                <Text style={[styles.metaSeparator, { color: muted }]}>·</Text>
                <View style={styles.metaItem}>
                  <Icon name="GitBranch" size={11} color={muted} />
                  <Text numberOfLines={1} style={[styles.metaText, { color: muted }]}>
                    {branch}
                  </Text>
                </View>
              </>
            ) : null}
            {hostLabel ? (
              <>
                <Text style={[styles.metaSeparator, { color: muted }]}>·</Text>
                <View style={styles.metaItem}>
                  <Icon name="Server" size={11} color={muted} />
                  <Text numberOfLines={1} style={[styles.metaText, { color: muted }]}>
                    {hostLabel}
                  </Text>
                </View>
              </>
            ) : null}
          </View>
        </View>
        <View style={styles.trailing}>
          {status ? (
            <Text numberOfLines={1} style={[styles.statusLabel, { color: status.color }]}>
              {status.label}
            </Text>
          ) : null}
          <View style={styles.statusSlot}>
            <StatusIndicator theme={theme} indicator={workspace.indicator} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Agent actions"
            hitSlop={6}
            onPress={(event) => openMenuAt(event, 2)}
            style={({ pressed }) => [
              styles.menuButton,
              { backgroundColor: pressed ? theme.colors.surface1 : "transparent" },
            ]}
          >
            <Icon name="MoreVertical" size={15} color={muted} />
          </Pressable>
        </View>
      </Pressable>
      <WorkspaceMenu
        workspace={workspace}
        resolvedTitle={title}
        theme={theme}
        open={menuOpen}
        anchor={menuAnchor}
        onOpenChange={setMenuOpen}
      />
    </>
  );
}
