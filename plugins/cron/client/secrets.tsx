import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import {
  copyText,
  FlatList,
  Icon,
  Modal,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  fieldsError,
  nameError,
  secretsGet,
  secretsList,
  secretsRemove,
  secretsSet,
  valueError,
  type SecretField,
} from "../shared/secrets";

type Theme = PluginScreenProps["theme"];
type Layout = PluginScreenProps["layout"];

type EntryInitial =
  | { name: string; format: "plain"; value: string; notes: string }
  | { name: string; format: "fields"; fields: SecretField[] };

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const start = text.search(/[A-Z][A-Z_]+: /);
  const body = start === -1 ? text : text.slice(start);
  return body.replace(/ (?:requestType|code)=.*$/, "");
}

function entrySize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function relativeTime(milliseconds: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - milliseconds) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(milliseconds).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function useStyles({ theme, layout }: Pick<PluginScreenProps, "theme" | "layout">) {
  return useMemo(() => {
    const { colors } = theme;
    const pad = layout.compact ? 14 : 20;
    return {
      screen: { flex: 1, backgroundColor: colors.surface0 },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 10,
        paddingHorizontal: pad,
        paddingVertical: layout.compact ? 10 : 12,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      toolbar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 10,
        paddingHorizontal: pad,
        paddingVertical: 8,
      },
      subtitle: { color: colors.foregroundMuted, fontSize: 12 },
      spacer: { flex: 1 },
      iconButton: { padding: 7, borderRadius: 8, backgroundColor: colors.surface2 },
      body: { flex: 1, flexDirection: layout.compact ? ("column" as const) : ("row" as const) },
      listPane: {
        flex: layout.compact ? 1 : undefined,
        width: layout.compact ? undefined : 320,
        maxWidth: layout.compact ? undefined : ("40%" as const),
        borderRightWidth: layout.compact ? 0 : 1,
        borderRightColor: colors.border,
        paddingHorizontal: layout.compact ? pad : 12,
        paddingTop: 12,
        gap: 10,
      },
      filters: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
      filter: {
        flex: 1,
        minWidth: 0,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        color: colors.foreground,
        backgroundColor: colors.surface2,
      },
      row: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingVertical: 9,
        paddingHorizontal: 10,
        borderRadius: 8,
      },
      rowSelected: { backgroundColor: colors.surface2 },
      rowName: { flex: 1, color: colors.foreground, fontSize: 14 },
      rowMeta: { color: colors.foregroundMuted, fontSize: 11 },
      detail: { flex: 1 },
      detailBody: { padding: layout.compact ? pad : 24, gap: 16 },
      detailHeader: { flexDirection: "row" as const, alignItems: "center" as const, gap: 10 },
      detailName: {
        flex: 1,
        color: colors.foreground,
        fontSize: layout.compact ? 18 : 20,
        fontWeight: "600" as const,
      },
      label: { color: colors.foregroundMuted, fontSize: 12, fontWeight: "600" as const },
      valueBox: {
        backgroundColor: colors.surface2,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        padding: 12,
      },
      value: {
        color: colors.foreground,
        fontSize: 14,
        fontFamily: layout.platform === "ios" ? "Menlo" : "monospace",
      },
      masked: { color: colors.foregroundMuted, fontSize: 14, letterSpacing: 2 },
      notes: { color: colors.foreground, fontSize: 14 },
      fieldsBox: { gap: 6 },
      fieldsHeading: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      fieldRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      fieldKey: {
        width: layout.compact ? 90 : 130,
        color: colors.foregroundMuted,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      fieldValue: {
        flex: 1,
        color: colors.foreground,
        fontSize: 14,
        fontFamily: layout.platform === "ios" ? "Menlo" : "monospace",
      },
      actions: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
      placeholder: {
        flex: 1,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        padding: pad,
        gap: 10,
      },
      placeholderText: { color: colors.foregroundMuted, fontSize: 14, textAlign: "center" as const },
      emptyList: { alignItems: "center" as const, paddingVertical: 24, gap: 10 },
      banner: {
        borderWidth: 1,
        borderColor: colors.statusDanger,
        borderRadius: 8,
        padding: 10,
        gap: 6,
      },
      bannerText: { color: colors.statusDanger, fontSize: 13 },
      form: { gap: 14 },
      field: { gap: 6 },
      modeTabs: {
        flexDirection: "row" as const,
        gap: 4,
        alignSelf: "flex-start" as const,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        padding: 3,
      },
      modeTab: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
      modeTabActive: { backgroundColor: colors.surface2 },
      modeTabText: { color: colors.foregroundMuted, fontSize: 13 },
      modeTabTextActive: { color: colors.foreground, fontWeight: "600" as const },
      fieldEditorRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6 },
      keyInput: { width: layout.compact ? 88 : 130 },
      fieldValueInput: { flex: 1, minWidth: 0 },
      hint: { color: colors.foregroundMuted, fontSize: 12 },
      input: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 9,
        color: colors.foreground,
        backgroundColor: colors.surface2,
      },
      valueWrap: { justifyContent: "center" as const },
      valueInput: { paddingRight: 40 },
      revealButton: {
        position: "absolute" as const,
        right: 6,
        top: 0,
        bottom: 0,
        justifyContent: "center" as const,
        paddingHorizontal: 6,
      },
      notesInput: { minHeight: 96, textAlignVertical: "top" as const },
      formError: { color: colors.statusDanger, fontSize: 13 },
      modalActions: {
        flexDirection: "row" as const,
        justifyContent: "flex-end" as const,
        gap: 10,
        flexWrap: "wrap" as const,
      },
      link: { color: colors.accent, fontSize: 13 },
      linkDanger: { color: colors.statusDanger, fontSize: 13 },
      disabled: { opacity: 0.5 },
    };
  }, [theme, layout]);
}

function Action({
  icon,
  label,
  onPress,
  theme,
  danger,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  theme: Theme;
  danger?: boolean;
}) {
  const color = danger ? theme.colors.statusDanger : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 8,
        backgroundColor: theme.colors.surface2,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={16} color={color} />
      <Text style={{ color, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

function ModalActions({
  styles,
  cancelLabel,
  onCancel,
  confirmLabel,
  confirmText,
  onConfirm,
  danger,
  busy,
  busyText,
}: {
  styles: ReturnType<typeof useStyles>;
  cancelLabel: string;
  onCancel: () => void;
  confirmLabel: string;
  confirmText: string;
  onConfirm: () => void;
  danger?: boolean;
  busy: boolean;
  busyText: string;
}) {
  return (
    <View style={styles.modalActions}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={cancelLabel}
        disabled={busy}
        onPress={onCancel}
      >
        <Text style={styles.link}>Cancel</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={confirmLabel}
        disabled={busy}
        onPress={onConfirm}
      >
        <Text style={[danger ? styles.linkDanger : styles.link, busy ? styles.disabled : null]}>
          {busy ? busyText : confirmText}
        </Text>
      </Pressable>
    </View>
  );
}

function EntryDetail({
  name,
  theme,
  layout,
  onClose,
  onDeleted,
  onEdited,
}: {
  name: string;
  theme: Theme;
  layout: Layout;
  onClose: (() => void) | null;
  onDeleted: (name: string) => void;
  onEdited: () => Promise<void>;
}) {
  const styles = useStyles({ theme, layout });
  const getSecret = useRpc(secretsGet);
  const removeSecret = useRpc(secretsRemove);
  const toast = useToast();
  const detail = useQuery({
    queryKey: ["secrets", "get", name],
    queryFn: () => getSecret({ name }),
    retry: false,
  });
  const [revealed, setRevealed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function copy(value: string, label: string) {
    try {
      await copyText(value);
      toast.show(`Copied ${label}`, { variant: "success" });
    } catch {
      toast.error(`Could not copy ${label}.`);
    }
  }

  async function deleteEntry() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await removeSecret({ name });
      toast.show("Entry deleted", { variant: "success" });
      onDeleted(name);
    } catch (error) {
      setDeleteError(messageOf(error));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <View style={styles.detail}>
      <ScrollView contentContainerStyle={styles.detailBody}>
        <View style={styles.detailHeader}>
          {onClose ? (
            <Action icon="ArrowLeft" label="Back to list" onPress={onClose} theme={theme} />
          ) : null}
          <Text style={styles.detailName}>{name}</Text>
        </View>
        {detail.isPending ? <Text style={styles.placeholderText}>Loading entry…</Text> : null}
        {detail.error ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{messageOf(detail.error)}</Text>
          </View>
        ) : null}
        {detail.data ? (
          detail.data.format === "fields" ? (
            <>
              <View style={styles.fieldsBox}>
                <View style={styles.fieldsHeading}>
                  <Text style={styles.label}>Fields</Text>
                  <Action
                    icon={revealed ? "EyeOff" : "Eye"}
                    label={revealed ? "Hide values" : "Reveal values"}
                    onPress={() => setRevealed((value) => !value)}
                    theme={theme}
                  />
                </View>
                {detail.data.fields.map((field) => (
                  <View key={field.key} style={styles.fieldRow}>
                    <Text style={styles.fieldKey}>{field.key}</Text>
                    <Text selectable={revealed} numberOfLines={1} style={styles.fieldValue}>
                      {revealed ? field.value : "••••••••••"}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Copy ${field.key}`}
                      onPress={() => void copy(field.value, field.key)}
                      style={styles.iconButton}
                    >
                      <Icon name="Copy" size={14} color={theme.colors.foregroundMuted} />
                    </Pressable>
                  </View>
                ))}
              </View>
              <View style={styles.actions}>
                <Action icon="Pencil" label="Edit" onPress={() => setEditing(true)} theme={theme} />
                <Action
                  icon="Trash2"
                  label="Delete"
                  danger
                  onPress={() => setConfirmDelete(true)}
                  theme={theme}
                />
              </View>
            </>
          ) : detail.data.format === "raw" ? (
            <>
              <View style={styles.banner}>
                <Text style={styles.bannerText}>
                  This entry uses a YAML shape the field editor does not handle, so it is
                  read-only here. Edit it with `gopass edit` if you need to change it.
                </Text>
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Body</Text>
                <View style={styles.valueBox}>
                  {revealed ? (
                    <Text selectable style={styles.value}>
                      {detail.data.raw}
                    </Text>
                  ) : (
                    <Text style={styles.masked}>••••••••••</Text>
                  )}
                </View>
              </View>
              <View style={styles.actions}>
                <Action
                  icon={revealed ? "EyeOff" : "Eye"}
                  label={revealed ? "Hide" : "Reveal"}
                  onPress={() => setRevealed((value) => !value)}
                  theme={theme}
                />
                <Action
                  icon="Copy"
                  label="Copy"
                  onPress={() => void copy(detail.data.raw ?? "", "body")}
                  theme={theme}
                />
                <Action
                  icon="Trash2"
                  label="Delete"
                  danger
                  onPress={() => setConfirmDelete(true)}
                  theme={theme}
                />
              </View>
            </>
          ) : (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>Value</Text>
                <View style={styles.valueBox}>
                  {revealed ? (
                    <Text selectable style={styles.value}>
                      {detail.data.value}
                    </Text>
                  ) : (
                    <Text style={styles.masked}>••••••••••</Text>
                  )}
                </View>
              </View>
              <View style={styles.actions}>
                <Action
                  icon={revealed ? "EyeOff" : "Eye"}
                  label={revealed ? "Hide" : "Reveal"}
                  onPress={() => setRevealed((value) => !value)}
                  theme={theme}
                />
                <Action icon="Copy" label="Copy" onPress={() => void copy(detail.data.value, "value")} theme={theme} />
                <Action icon="Pencil" label="Edit" onPress={() => setEditing(true)} theme={theme} />
                <Action
                  icon="Trash2"
                  label="Delete"
                  danger
                  onPress={() => setConfirmDelete(true)}
                  theme={theme}
                />
              </View>
              {detail.data.notes !== "" ? (
                <View style={styles.field}>
                  <Text style={styles.label}>Notes</Text>
                  <Text selectable style={styles.notes}>
                    {detail.data.notes}
                  </Text>
                </View>
              ) : null}
            </>
          )
        ) : null}
      </ScrollView>

      {editing && detail.data && detail.data.format !== "raw" ? (
        <EntryModal
          theme={theme}
          layout={layout}
          initial={
            detail.data.format === "fields"
              ? { name, format: "fields", fields: detail.data.fields }
              : { name, format: "plain", value: detail.data.value, notes: detail.data.notes }
          }
          onClose={() => setEditing(false)}
          onSaved={async () => {
            await detail.refetch();
            await onEdited();
            setEditing(false);
            toast.show("Entry updated", { variant: "success" });
          }}
        />
      ) : null}

      <Modal
        title="Delete entry?"
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmDelete(false);
            setDeleteError(null);
          }
        }}
      >
        <Modal.Content>
          <View style={styles.form}>
            <Text style={styles.notes}>
              {name} will be removed from the password store.
            </Text>
            {deleteError ? <Text style={styles.formError}>{deleteError}</Text> : null}
            <ModalActions
              styles={styles}
              cancelLabel="Cancel delete"
              onCancel={() => {
                setConfirmDelete(false);
                setDeleteError(null);
              }}
              confirmLabel="Confirm delete"
              confirmText="Delete"
              busyText="Deleting…"
              danger
              busy={deleting}
              onConfirm={() => void deleteEntry()}
            />
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}

function EntryModal({
  theme,
  layout,
  initial,
  onClose,
  onSaved,
}: {
  theme: Theme;
  layout: Layout;
  initial?: EntryInitial;
  onClose: () => void;
  onSaved: (name: string, keepOpen: boolean) => Promise<void>;
}) {
  const styles = useStyles({ theme, layout });
  const editing = initial !== undefined;
  const setSecret = useRpc(secretsSet);
  const [name, setName] = useState(initial?.name ?? "");
  const [mode, setMode] = useState<"fields" | "plain">(initial?.format ?? "fields");
  const [fields, setFields] = useState<SecretField[]>(
    initial?.format === "fields" ? initial.fields : [{ key: "password", value: "" }],
  );
  const [value, setValue] = useState(initial?.format === "plain" ? initial.value : "");
  const [notes, setNotes] = useState(initial?.format === "plain" ? initial.notes : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [againAfterConfirm, setAgainAfterConfirm] = useState(false);
  const [reveal, setReveal] = useState(false);
  const canSwitch = !editing;
  const cleanFields = fields.map((field) => ({ key: field.key.trim(), value: field.value }));

  function updateField(index: number, patch: Partial<SecretField>) {
    setFields((current) =>
      current.map((field, position) => (position === index ? { ...field, ...patch } : field)),
    );
  }

  function removeField(index: number) {
    setFields((current) => current.filter((_, position) => position !== index));
  }

  function addField() {
    setFields((current) => [...current, { key: "", value: "" }]);
  }

  async function save(overwrite: boolean, again = false) {
    const cleanName = name.trim();
    const cleanNotes = notes.trimEnd();
    if (!editing) {
      const problem = nameError(cleanName);
      if (problem) {
        setConfirming(false);
        setError(problem);
        return;
      }
    }
    const problem = mode === "fields" ? fieldsError(cleanFields) : valueError(value);
    if (problem) {
      setConfirming(false);
      setError(problem);
      return;
    }
    const replace = editing || overwrite;
    setSaving(true);
    setError(null);
    try {
      await setSecret(
        mode === "fields"
          ? { name: cleanName, fields: cleanFields, overwrite: replace }
          : {
              name: cleanName,
              value,
              notes: cleanNotes === "" ? undefined : cleanNotes,
              overwrite: replace,
            },
      );
      setConfirming(false);
      setAgainAfterConfirm(false);
      await onSaved(cleanName, again);
      if (again) {
        setName("");
        setFields([{ key: "password", value: "" }]);
        setValue("");
        setNotes("");
        setReveal(false);
      }
    } catch (caught) {
      const body = messageOf(caught);
      if (!replace && body.startsWith("EXISTS:")) {
        setConfirming(true);
        setAgainAfterConfirm(again);
        return;
      }
      setError(body);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={editing ? "Edit entry" : confirming ? "Replace entry?" : "Add entry"}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Content>
        {confirming ? (
          <View style={styles.form}>
            <Text style={styles.notes}>
              {name} already exists. Replacing it overwrites its contents.
            </Text>
            {error ? <Text style={styles.formError}>{error}</Text> : null}
            <ModalActions
              styles={styles}
              cancelLabel="Cancel replace"
              onCancel={() => {
                setConfirming(false);
                setAgainAfterConfirm(false);
                setError(null);
              }}
              confirmLabel="Confirm replace"
              confirmText="Replace"
              busyText="Saving…"
              danger
              busy={saving}
              onConfirm={() => void save(true, againAfterConfirm)}
            />
          </View>
        ) : (
          <View style={styles.form}>
            <View style={styles.field}>
              <Text style={styles.label}>Name</Text>
              {editing ? (
                <View style={styles.valueBox}>
                  <Text selectable style={styles.notes}>
                    {name}
                  </Text>
                </View>
              ) : (
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="service/resource"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
              )}
            </View>
            {canSwitch ? (
              <View style={styles.modeTabs}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === "fields" }}
                  onPress={() => setMode("fields")}
                  style={[styles.modeTab, mode === "fields" ? styles.modeTabActive : null]}
                >
                  <Text style={[styles.modeTabText, mode === "fields" ? styles.modeTabTextActive : null]}>
                    Fields
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === "plain" }}
                  onPress={() => setMode("plain")}
                  style={[styles.modeTab, mode === "plain" ? styles.modeTabActive : null]}
                >
                  <Text style={[styles.modeTabText, mode === "plain" ? styles.modeTabTextActive : null]}>
                    Single value
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {mode === "fields" ? (
              <View style={styles.field}>
                <View style={styles.fieldsHeading}>
                  <Text style={styles.label}>Fields</Text>
                  <Action
                    icon={reveal ? "EyeOff" : "Eye"}
                    label={reveal ? "Hide values" : "Reveal values"}
                    onPress={() => setReveal((shown) => !shown)}
                    theme={theme}
                  />
                </View>
                {fields.map((field, index) => (
                  <View key={index} style={styles.fieldEditorRow}>
                    <TextInput
                      value={field.key}
                      onChangeText={(key) => updateField(index, { key })}
                      placeholder="key"
                      placeholderTextColor={theme.colors.foregroundMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[styles.input, styles.keyInput]}
                    />
                    <TextInput
                      value={field.value}
                      onChangeText={(next) => updateField(index, { value: next })}
                      placeholder="value"
                      placeholderTextColor={theme.colors.foregroundMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      secureTextEntry={!reveal}
                      style={[styles.input, styles.fieldValueInput]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${field.key === "" ? "field" : field.key}`}
                      onPress={() => removeField(index)}
                      style={styles.iconButton}
                    >
                      <Icon name="X" size={15} color={theme.colors.foregroundMuted} />
                    </Pressable>
                  </View>
                ))}
                <Pressable accessibilityRole="button" onPress={addField}>
                  <Text style={styles.link}>+ Add field</Text>
                </Pressable>
                <Text style={styles.hint}>
                  Stored as `---` followed by `key: value` lines, so commands can read one
                  credential with `gopass show -o NAME KEY`.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.field}>
                  <Text style={styles.label}>Value</Text>
                  <View style={styles.valueWrap}>
                    <TextInput
                      value={value}
                      onChangeText={setValue}
                      placeholder="Secret value"
                      placeholderTextColor={theme.colors.foregroundMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      secureTextEntry={!reveal}
                      style={[styles.input, styles.valueInput]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={reveal ? "Hide value" : "Show value"}
                      onPress={() => setReveal((shown) => !shown)}
                      style={styles.revealButton}
                    >
                      <Icon
                        name={reveal ? "EyeOff" : "Eye"}
                        size={16}
                        color={theme.colors.foregroundMuted}
                      />
                    </Pressable>
                  </View>
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>Notes</Text>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Optional"
                    placeholderTextColor={theme.colors.foregroundMuted}
                    multiline
                    style={[styles.input, styles.notesInput]}
                  />
                </View>
              </>
            )}
            {error ? <Text style={styles.formError}>{error}</Text> : null}
            {!editing ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save and add another"
                disabled={saving}
                onPress={() => void save(false, true)}
              >
                <Text style={[styles.link, saving ? styles.disabled : null]}>
                  Save and add another
                </Text>
              </Pressable>
            ) : null}
            <ModalActions
              styles={styles}
              cancelLabel={editing ? "Cancel edit" : "Cancel add"}
              onCancel={onClose}
              confirmLabel={editing ? "Save changes" : "Save entry"}
              confirmText="Save"
              busyText="Saving…"
              busy={saving}
              onConfirm={() => void save(false)}
            />
          </View>
        )}
      </Modal.Content>
    </Modal>
  );
}

export function SecretsPane({ theme, layout }: Pick<PluginScreenProps, "theme" | "layout">) {
  const styles = useStyles({ theme, layout });
  const listSecrets = useRpc(secretsList);
  const toast = useToast();
  const list = useQuery({
    queryKey: ["secrets", "list"],
    queryFn: () => listSecrets({}),
    retry: false,
  });
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const entries = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (list.data?.entries ?? []).filter((entry) =>
      entry.name.toLowerCase().includes(needle),
    );
  }, [list.data, filter]);

  useEffect(
    function selectFirstOnWide() {
      if (layout.compact || selected !== null) return;
      const first = entries[0];
      if (first) setSelected(first.name);
    },
    [entries, layout.compact, selected],
  );

  const total = list.data?.entries.length ?? 0;
  const countLabel = list.isPending
    ? "Loading…"
    : filter.trim() !== ""
      ? `${entries.length} of ${total} entries`
      : `${total} ${total === 1 ? "entry" : "entries"}`;

  function select(name: string) {
    setSelected(name);
  }

  async function saved(name: string, keepOpen = false) {
    setFilter("");
    setSelected(name);
    await list.refetch();
    if (!keepOpen) setAdding(false);
    toast.show("Entry saved", { variant: "success" });
  }

  async function deleted(name: string) {
    const result = await list.refetch();
    const needle = filter.trim().toLowerCase();
    const next = (result.data?.entries ?? []).find(
      (entry) => entry.name !== name && entry.name.toLowerCase().includes(needle),
    );
    setSelected(layout.compact ? null : (next?.name ?? null));
  }

  const listPane = (
    <View style={styles.listPane}>
      <View style={styles.filters}>
        <TextInput
          value={filter}
          onChangeText={setFilter}
          placeholder="Filter entries"
          placeholderTextColor={theme.colors.foregroundMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.filter}
        />
        {filter.trim() === "" ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear filter" onPress={() => setFilter("")}>
            <Text style={styles.link}>Clear</Text>
          </Pressable>
        )}
      </View>
      {list.error ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{messageOf(list.error)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Retry listing" onPress={() => void list.refetch()}>
            <Text style={styles.link}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      {list.isPending ? <Text style={styles.placeholderText}>Loading entries…</Text> : null}
      <FlatList
        data={entries}
        keyExtractor={(entry) => entry.name}
        style={{ flex: 1 }}
        ListEmptyComponent={
          list.isPending || list.error ? null : (
            <View style={styles.emptyList}>
              <Text style={styles.placeholderText}>
                {filter.trim() === "" ? "No entries in this store yet." : "No entries match the filter."}
              </Text>
              {filter.trim() === "" ? (
                <Action icon="Plus" label="Add entry" onPress={() => setAdding(true)} theme={theme} />
              ) : null}
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.name}`}
            onPress={() => select(item.name)}
            style={({ pressed }) => [
              styles.row,
              selected === item.name ? styles.rowSelected : null,
              pressed ? styles.rowSelected : null,
            ]}
          >
            <Icon name="KeyRound" size={15} color={theme.colors.foregroundMuted} />
            <Text numberOfLines={1} style={styles.rowName}>
              {item.name}
            </Text>
            <Text style={styles.rowMeta}>
              {entrySize(item.bytes)} · {relativeTime(item.updatedAt)}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );

  const detail = selected ? (
    <EntryDetail
      key={selected}
      name={selected}
      theme={theme}
      layout={layout}
      onClose={layout.compact ? () => setSelected(null) : null}
      onDeleted={(name) => void deleted(name)}
      onEdited={async () => {
        await list.refetch();
      }}
    />
  ) : (
    <View style={styles.placeholder}>
      <Icon name="KeyRound" size={28} color={theme.colors.foregroundMuted} />
      <Text style={styles.placeholderText}>Select an entry to see its contents.</Text>
    </View>
  );

  return (
    <View style={styles.screen}>
      <View style={styles.toolbar}>
        <Text style={styles.subtitle}>{countLabel}</Text>
        <View style={styles.spacer} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh entries"
          onPress={() => void list.refetch()}
          style={styles.iconButton}
        >
          <Icon name="RefreshCw" size={16} color={theme.colors.foreground} />
        </Pressable>
        <Action
          icon="Plus"
          label={layout.compact ? "Add" : "Add entry"}
          onPress={() => setAdding(true)}
          theme={theme}
        />
      </View>
      <View style={styles.body}>
        {layout.compact && selected ? (
          detail
        ) : (
          <>
            {listPane}
            {layout.compact ? null : detail}
          </>
        )}
      </View>
      {adding ? (
        <EntryModal
          theme={theme}
          layout={layout}
          onClose={() => setAdding(false)}
          onSaved={async (name, keepOpen) => {
            await saved(name, keepOpen);
          }}
        />
      ) : null}
    </View>
  );
}
