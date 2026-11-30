import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Pressable, Text } from "react-native";

import { HISTORY_SCREEN_ID, NEW_WORKSPACE_SCREEN_ID } from "./screen";

export function WorkspaceHistorySidebarItem({
  theme,
  currentScreen,
  openScreen,
}: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="History"
      label="History & new"
      active={
        currentScreen?.screenId === HISTORY_SCREEN_ID ||
        currentScreen?.screenId === NEW_WORKSPACE_SCREEN_ID
      }
      onPress={() => openScreen({ screenId: HISTORY_SCREEN_ID })}
      trailing={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New workspace"
          onPress={() => openScreen({ screenId: NEW_WORKSPACE_SCREEN_ID })}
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
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 17, lineHeight: 19 }}>
            +
          </Text>
        </Pressable>
      }
    />
  );
}
