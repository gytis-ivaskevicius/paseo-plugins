/**
 * The secrets half: the handlers, the store mount check, and the exact
 * arguments gopass is given. A fake `gopass` on `GOPASS_BIN` keeps the real
 * store and the real key out of the test.
 */
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getEntry, listEntries, removeEntry, setEntry } from "./secrets";

const FAKE = `#!/bin/sh
store="$PASSWORD_STORE_DIR"
case "$1" in
  show)
    [ "$2" = "--noparsing" ] || { echo "expected --noparsing" >&2; exit 2; }
    f="$store/$3.gpg"
    [ -f "$f" ] || { echo "entry is not in the password store" >&2; exit 11; }
    cat "$f" ;;
  insert)
    [ "$2" = "-f" ] || { echo "expected -f" >&2; exit 2; }
    f="$store/$3.gpg"
    mkdir -p "$(dirname "$f")"
    cat > "$f" ;;
  rm)
    [ "$2" = "-f" ] || { echo "expected -f" >&2; exit 2; }
    f="$store/$3.gpg"
    [ -f "$f" ] || { echo "does not exist" >&2; exit 10; }
    rm -f "$f" ;;
  *) echo "unexpected command $1" >&2; exit 2 ;;
esac
`;

let root: string;
let store: string;
let saved: Record<string, string | undefined>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "paseo-secrets-"));
  store = join(root, "store");
  mkdirSync(store);
  const gopassHome = join(root, "home");
  mkdirSync(join(gopassHome, ".local", "share", "gopass", "stores"), { recursive: true });
  symlinkSync(store, join(gopassHome, ".local", "share", "gopass", "stores", "root"));
  const bin = join(root, "gopass");
  writeFileSync(bin, FAKE, { mode: 0o755 });
  saved = {
    PASSWORD_STORE_DIR: process.env.PASSWORD_STORE_DIR,
    GOPASS_HOMEDIR: process.env.GOPASS_HOMEDIR,
    GOPASS_BIN: process.env.GOPASS_BIN,
  };
  process.env.PASSWORD_STORE_DIR = store;
  process.env.GOPASS_HOMEDIR = gopassHome;
  process.env.GOPASS_BIN = bin;
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(root, { recursive: true, force: true });
});

describe("secrets", () => {
  it("creates the gopass store mount when it is missing", async () => {
    const link = join(process.env.GOPASS_HOMEDIR ?? "", ".local", "share", "gopass", "stores", "root");
    rmSync(link);
    await setEntry({ name: "svc/account", value: "x" });
    expect(realpathSync(link)).toBe(realpathSync(store));
  });

  it("round-trips a value and notes through gopass", async () => {
    await setEntry({ name: "cloudflare/account", value: "tok", notes: "account_id: 1" });
    await expect(getEntry({ name: "cloudflare/account" })).resolves.toEqual({
      name: "cloudflare/account",
      format: "plain",
      value: "tok",
      notes: "account_id: 1",
      fields: [],
    });
    expect(readdirSync(join(store, "cloudflare"))).toEqual(["account.gpg"]);
  });

  it("round-trips fields as a gopass YAML entry", async () => {
    await setEntry({
      name: "svc/account",
      fields: [
        { key: "username", value: "alice" },
        { key: "password", value: "#pa'ss word: with \\ and \"quotes\"" },
      ],
    });
    await expect(getEntry({ name: "svc/account" })).resolves.toEqual({
      name: "svc/account",
      format: "fields",
      value: "",
      notes: "",
      fields: [
        { key: "username", value: "alice" },
        { key: "password", value: "#pa'ss word: with \\ and \"quotes\"" },
      ],
    });
    await expect(listEntries({})).resolves.toMatchObject({
      entries: [{ name: "svc/account" }],
    });
  });

  it("keeps an unsupported YAML shape read-only", async () => {
    mkdirSync(join(store, "svc"), { recursive: true });
    writeFileSync(join(store, "svc", "nested.gpg"), "---\nuser:\n  name: alice\n");
    await expect(getEntry({ name: "svc/nested" })).resolves.toEqual({
      name: "svc/nested",
      format: "raw",
      value: "",
      notes: "",
      fields: [],
      raw: "---\nuser:\n  name: alice\n",
    });
  });

  it("rejects duplicate or invalid field keys", async () => {
    await expect(
      setEntry({
        name: "svc/account",
        fields: [
          { key: "password", value: "one" },
          { key: "password", value: "two" },
        ],
      }),
    ).rejects.toThrow("INVALID_FIELDS");
    await expect(
      setEntry({ name: "svc/account", fields: [{ key: "has space", value: "x" }] }),
    ).rejects.toThrow("INVALID_FIELDS");
  });

  it("rejects a request with both a value and fields", async () => {
    await expect(
      setEntry({ name: "svc/account", value: "x", fields: [{ key: "password", value: "y" }] }),
    ).rejects.toThrow("INVALID_INPUT");
  });

  it("keeps a value containing a colon intact", async () => {
    await setEntry({ name: "svc/key", value: "user:pass:word" });
    await expect(getEntry({ name: "svc/key" })).resolves.toMatchObject({
      value: "user:pass:word",
      notes: "",
    });
  });

  it("reports a missing entry", async () => {
    await expect(getEntry({ name: "svc/none" })).rejects.toThrow("NOT_FOUND");
  });

  it("refuses to replace without overwrite", async () => {
    await setEntry({ name: "svc/key", value: "one" });
    await expect(setEntry({ name: "svc/key", value: "two" })).rejects.toThrow("EXISTS");
    await setEntry({ name: "svc/key", value: "two", overwrite: true });
    await expect(getEntry({ name: "svc/key" })).resolves.toMatchObject({ value: "two" });
  });

  it("lists and filters entries without decrypting", async () => {
    await setEntry({ name: "a/one", value: "1" });
    await setEntry({ name: "b/two", value: "2" });
    await expect(listEntries({})).resolves.toMatchObject({
      entries: [{ name: "a/one" }, { name: "b/two" }],
    });
    await expect(listEntries({ query: "tw" })).resolves.toMatchObject({
      entries: [{ name: "b/two" }],
    });
  });

  it("removes an entry", async () => {
    await setEntry({ name: "svc/key", value: "1" });
    await removeEntry({ name: "svc/key" });
    await expect(getEntry({ name: "svc/key" })).rejects.toThrow("NOT_FOUND");
    await expect(listEntries({})).resolves.toEqual({ entries: [] });
  });

  it("rejects an empty value", async () => {
    await expect(setEntry({ name: "svc/key", value: "" })).rejects.toThrow("EMPTY_VALUE");
  });

  it("refuses a gopass mount that points elsewhere", async () => {
    const other = join(root, "other");
    mkdirSync(other);
    process.env.PASSWORD_STORE_DIR = other;
    await expect(listEntries({})).rejects.toThrow("STORE_NOT_MOUNTED");
  });
});
