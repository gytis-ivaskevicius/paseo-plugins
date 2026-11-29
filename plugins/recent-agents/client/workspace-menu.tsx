import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { usePaseo } from "@getpaseo/plugin/client";
import { copyText, Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import {
  Modal as RNModal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

type Theme = PluginSidebarViewProps["theme"];

const styles = StyleSheet.create({
  actions: { padding: 8, gap: 2 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 9,
    paddingHorizontal: 9,
    borderRadius: 8,
  },
  label: { fontSize: 13 },
  divider: { height: 1, marginVertical: 4 },
  overlay: { flex: 1 },
  popover: {
    position: "absolute",
    borderRadius: 10,
    borderWidth: 1,
    elevation: 12,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  renameForm: { padding: 16, gap: 12 },
  input: {
    height: 42,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
  },
  buttonRow: { flexDirection: "row", gap: 8 },
  button: {
    flex: 1,
    height: 38,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonLabel: { fontSize: 13, fontWeight: "600" },
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function MenuItem({
  icon,
  label,
  theme,
  danger = false,
  onPress,
}: {
  icon: string;
  label: string;
  theme: Theme;
  danger?: boolean;
  onPress: () => void;
}) {
  const color = danger ? theme.colors.statusDanger : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.item,
        { backgroundColor: pressed ? theme.colors.surface1 : "transparent" },
      ]}
    >
      <Icon name={icon} size={15} color={color} />
      <Text style={[styles.label, { color }]}>{label}</Text>
    </Pressable>
  );
}

export function WorkspaceMenu({
  workspace,
  resolvedTitle,
  theme,
  open,
  anchor,
  onOpenChange,
}: {
  workspace: PluginWorkspaceSnapshot;
  resolvedTitle: string;
  theme: Theme;
  open: boolean;
  anchor: { x: number; y: number } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const paseo = usePaseo();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [menuHeight, setMenuHeight] = useState(0);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const pinned = workspace.pinnedAt !== null;
  const menuWidth = Math.min(220, windowWidth - 16);
  const effectiveHeight = menuHeight || 280;
  const left = anchor
    ? Math.min(Math.max(8, anchor.x), Math.max(8, windowWidth - menuWidth - 8))
    : Math.max(8, (windowWidth - menuWidth) / 2);
  const top = anchor
    ? Math.min(Math.max(8, anchor.y), Math.max(8, windowHeight - effectiveHeight - 8))
    : Math.max(8, (windowHeight - effectiveHeight) / 2);

  const run = (action: () => Promise<unknown>) => {
    if (busy) return;
    onOpenChange(false);
    setBusy(true);
    action()
      .catch((error) => toast.error(errorMessage(error)))
      .finally(() => setBusy(false));
  };

  const startRename = () => {
    setDraft(resolvedTitle);
    onOpenChange(false);
    setRenameOpen(true);
  };

  const submitRename = () => {
    if (busy) return;
    setBusy(true);
    paseo.workspaces
      .ref(workspace.ref)
      .setTitle(draft.trim() || null)
      .then(() => {
        setRenameOpen(false);
        toast.show("Renamed", { variant: "success" });
      })
      .catch((error) => toast.error(errorMessage(error)))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <RNModal
        transparent
        visible={open}
        animationType="none"
        onRequestClose={() => onOpenChange(false)}
      >
        <View style={styles.overlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            style={StyleSheet.absoluteFill}
            onPress={() => onOpenChange(false)}
          />
          <View
            onLayout={(event) => setMenuHeight(event.nativeEvent.layout.height)}
            style={[
              styles.popover,
              {
                left,
                top,
                width: menuWidth,
                maxHeight: windowHeight - 16,
                backgroundColor: theme.colors.surface2,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <View style={styles.actions}>
              <MenuItem
                icon="Copy"
                label="Copy path"
                theme={theme}
                onPress={() =>
                  run(async () => {
                    await copyText(workspace.directory);
                    toast.show("Path copied", { variant: "success" });
                  })
                }
              />
              {workspace.branch ? (
                <MenuItem
                  icon="GitBranch"
                  label="Copy branch name"
                  theme={theme}
                  onPress={() =>
                    run(async () => {
                      await copyText(workspace.branch ?? "");
                      toast.show("Branch name copied", { variant: "success" });
                    })
                  }
                />
              ) : null}
              <MenuItem icon="Pencil" label="Rename" theme={theme} onPress={startRename} />
              <MenuItem
                icon={pinned ? "PinOff" : "Pin"}
                label={pinned ? "Unpin from top" : "Pin to top"}
                theme={theme}
                onPress={() =>
                  run(() => paseo.workspaces.ref(workspace.ref).setPinned(!pinned))
                }
              />
              <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />
              <MenuItem
                icon="Archive"
                label="Archive"
                theme={theme}
                danger
                onPress={() =>
                  run(async () => {
                    await paseo.workspaces.ref(workspace.ref).archive();
                    toast.show("Archived", { variant: "success" });
                  })
                }
              />
            </View>
          </View>
        </View>
      </RNModal>
      <Modal title="Rename agent" open={renameOpen} onOpenChange={setRenameOpen}>
        <Modal.Content contentContainerStyle={styles.renameForm}>
          <TextInput
            autoFocus
            value={draft}
            onChangeText={setDraft}
            placeholder={workspace.name}
            placeholderTextColor={theme.colors.foregroundMuted}
            selectionColor={theme.colors.accent}
            returnKeyType="done"
            onSubmitEditing={submitRename}
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface1,
                borderColor: theme.colors.border,
                color: theme.colors.foreground,
              },
            ]}
          />
          <View style={styles.buttonRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel rename"
              onPress={() => setRenameOpen(false)}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1 },
              ]}
            >
              <Text style={[styles.buttonLabel, { color: theme.colors.foreground }]}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save name"
              disabled={busy}
              onPress={submitRename}
              style={({ pressed }) => [
                styles.button,
                {
                  backgroundColor: pressed ? theme.colors.surface2 : theme.colors.accent,
                  opacity: busy ? 0.6 : 1,
                },
              ]}
            >
              <Text style={[styles.buttonLabel, { color: theme.colors.accentForeground }]}>
                {busy ? "Saving…" : "Save"}
              </Text>
            </Pressable>
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}
