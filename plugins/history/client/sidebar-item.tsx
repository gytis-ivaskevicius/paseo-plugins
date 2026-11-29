import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Pressable, Text } from "react-native";

import { HistoryPopover, NewWorkspacePopover } from "./history-popover";

export function WorkspaceHistorySidebarItem({
  theme,
  host,
  openPopover,
}: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="History"
      label="History & new"
      onPress={() => openPopover(HistoryPopover)}
      trailing={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New workspace"
          onPress={() => openPopover(NewWorkspacePopover)}
          hitSlop={8}
          style={({ pressed }) => ({
            width: 24,
            height: 24,
            borderRadius: 6,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: pressed ? theme.colors.surface2 : "transparent",
          })}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 17, lineHeight: 19 }}>+</Text>
        </Pressable>
      }
    />
  );
}
