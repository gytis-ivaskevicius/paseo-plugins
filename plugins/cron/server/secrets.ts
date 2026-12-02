import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, readdir, realpath, stat, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { RpcInput } from "@getpaseo/plugin";
import { isMap, isNode, isScalar, parseDocument, stringify } from "yaml";
import {
  entryNameError,
  fieldKeyError,
  fieldsError,
  nameError,
  type SecretField,
  secretsGet,
  secretsList,
  secretsRemove,
  secretsSet,
  valueError,
} from "../shared/secrets";

function storeRoot(): string {
  return process.env.PASSWORD_STORE_DIR ?? path.join(homedir(), ".password-store");
}

function gopassRoot(): string {
  const home = process.env.GOPASS_HOMEDIR ?? homedir();
  return path.join(home, ".local", "share", "gopass", "stores", "root");
}

function entryPath(name: string): string {
  return path.join(storeRoot(), `${name}.gpg`);
}

async function mountedStore(): Promise<string | null> {
  return realpath(gopassRoot()).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw new Error(`STORE_UNREADABLE: Could not resolve ${gopassRoot()}: ${error.message}`);
  });
}

async function mountStore(root: string): Promise<string> {
  await mkdir(path.dirname(gopassRoot()), { recursive: true, mode: 0o700 });
  await symlink(root, gopassRoot()).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") {
      throw new Error(
        `STORE_MOUNT_FAILED: Could not link ${gopassRoot()} to ${root}: ${error.message}`,
      );
    }
  });
  const mounted = await mountedStore();
  if (mounted === null) {
    throw new Error(`STORE_MOUNT_FAILED: Could not resolve ${gopassRoot()} after linking it.`);
  }
  return mounted;
}

async function assertStore(): Promise<string> {
  const root = storeRoot();
  try {
    await access(root, constants.R_OK);
  } catch {
    throw new Error(
      `STORE_NOT_FOUND: Password store not found at ${root}. Set PASSWORD_STORE_DIR or create the store.`,
    );
  }
  const mounted = (await mountedStore()) ?? (await mountStore(root));
  const resolvedRoot = await realpath(root).catch((error: NodeJS.ErrnoException) => {
    throw new Error(`STORE_UNREADABLE: Could not resolve ${root}: ${error.message}`);
  });
  if (mounted !== resolvedRoot) {
    throw new Error(
      `STORE_NOT_MOUNTED: gopass reads ${mounted}, but PASSWORD_STORE_DIR points at ${root}. Use one path for both.`,
    );
  }
  return root;
}

async function executable(candidate: string): Promise<boolean> {
  try {
    await access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveGopass(): Promise<string> {
  const candidates: string[] = [];
  if (process.env.GOPASS_BIN) candidates.push(process.env.GOPASS_BIN);
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, "gopass"));
  }
  candidates.push(path.join(homedir(), ".nix-profile", "bin", "gopass"));
  for (const candidate of candidates) {
    if (await executable(candidate)) return candidate;
  }
  throw new Error("GOPASS_NOT_FOUND: gopass was not found. Set GOPASS_BIN or put gopass on PATH.");
}

function checkedEntryName(name: string): void {
  const problem = entryNameError(name);
  if (problem) throw new Error(`INVALID_NAME: ${problem}`);
}

async function exists(name: string): Promise<boolean> {
  try {
    await access(entryPath(name), constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

const writeQueues = new Map<string, Promise<void>>();

async function withWriteLock<T>(name: string, run: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(name) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => gate);
  writeQueues.set(name, queued);
  await previous;
  try {
    return await run();
  } finally {
    release();
    if (writeQueues.get(name) === queued) writeQueues.delete(name);
  }
}

interface PassResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function runGopass(args: string[], input = ""): Promise<PassResult> {
  const bin = await resolveGopass();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => {
      reject(new Error(`GOPASS_NOT_FOUND: Could not run gopass: ${error.message}`));
    });
    child.on("close", (code) => {
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

interface Entry {
  name: string;
  updatedAt: number;
  bytes: number;
}

async function walk(root: string, dir: string, isRoot = false): Promise<Entry[]> {
  let dirents;
  try {
    dirents = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (!isRoot && (error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const found: Entry[] = [];
  for (const dirent of dirents) {
    if (dirent.name.startsWith(".")) continue;
    const full = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      found.push(...(await walk(root, full)));
    } else if (dirent.isFile() && dirent.name.endsWith(".gpg")) {
      try {
        const info = await stat(full);
        found.push({
          name: path.relative(root, full).slice(0, -4).split(path.sep).join("/"),
          updatedAt: info.mtimeMs,
          bytes: info.size,
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw error;
      }
    }
  }
  return found;
}

export async function listEntries({ query }: RpcInput<typeof secretsList>) {
  const root = await assertStore();
  await resolveGopass();
  let entries: Entry[];
  try {
    entries = await walk(root, root, true);
  } catch (error) {
    throw new Error(
      `STORE_READ_FAILED: Could not read the password store at ${root}: ${(error as Error).message}`,
    );
  }
  const wanted = query?.toLowerCase() ?? "";
  return {
    entries: entries
      .filter((entry) => entry.name.toLowerCase().includes(wanted))
      .sort((left, right) => left.name.localeCompare(right.name)),
  };
}

const isField = (field: SecretField | null): field is SecretField => field !== null;

function readFields(body: string): SecretField[] | null {
  const doc = parseDocument(body, { schema: "failsafe" });
  const map = doc.contents;
  if (doc.errors.length > 0 || !isMap(map)) return null;
  const commented = map.items.some((pair) =>
    [map, pair.key, pair.value].some(
      (node) => isNode(node) && Boolean(node.comment || node.commentBefore),
    ),
  );
  if (commented || doc.comment || doc.commentBefore) return null;
  const fields = map.items.map(({ key, value }) => {
    if (!isScalar(key) || typeof key.value !== "string") return null;
    if (!isScalar(value) || typeof value.value !== "string") return null;
    if (key.anchor || key.tag || value.anchor || value.tag) return null;
    if (fieldKeyError(key.value) !== null || value.value.includes("\n")) return null;
    return { key: key.value, value: value.value };
  });
  const valid = fields.filter(isField);
  return valid.length > 0 && valid.length === fields.length ? valid : null;
}

function parseBody(body: string) {
  const lines = body.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (lines[0] !== "---") {
    const [value = "", ...rest] = lines;
    return { format: "plain" as const, value, notes: rest.join("\n"), fields: [] };
  }
  const fields = readFields(lines.slice(1).join("\n"));
  return fields === null
    ? { format: "raw" as const, value: "", notes: "", fields: [], raw: body }
    : { format: "fields" as const, value: "", notes: "", fields };
}

function fieldsBody(fields: SecretField[]): string {
  const body = stringify(
    Object.fromEntries(fields.map((field) => [field.key, field.value])),
    { schema: "failsafe" },
  );
  return `---\n${body}`;
}

export async function getEntry({
  name,
}: RpcInput<typeof secretsGet>) {
  checkedEntryName(name);
  await assertStore();
  const result = await runGopass(["show", "--noparsing", name]);
  if (result.code === 11) throw new Error(`NOT_FOUND: No entry named ${name}.`);
  if (result.code !== 0) {
    throw new Error(`PASS_FAILED: ${result.stderr.trim() || `gopass show exited ${result.code}`}`);
  }
  return { name, ...parseBody(result.stdout) };
}

export async function setEntry({
  name,
  value,
  notes,
  fields,
  overwrite,
}: RpcInput<typeof secretsSet>) {
  const relaxed = entryNameError(name);
  if (relaxed) throw new Error(`INVALID_NAME: ${relaxed}`);
  if ((value === undefined) === (fields === undefined)) {
    throw new Error("INVALID_INPUT: Provide either a value or a list of fields.");
  }
  if (fields !== undefined) {
    const problem = fieldsError(fields);
    if (problem) throw new Error(`INVALID_FIELDS: ${problem}`);
  } else {
    const problem = valueError(value ?? "");
    if (problem) {
      throw new Error(`${value === "" ? "EMPTY_VALUE" : "INVALID_VALUE"}: ${problem}`);
    }
  }
  await assertStore();
  return withWriteLock(name, async () => {
    const strict = nameError(name);
    if (strict && !(overwrite && (await exists(name)))) {
      throw new Error(`INVALID_NAME: ${strict}`);
    }
    if (!overwrite && (await exists(name))) {
      throw new Error(`EXISTS: ${name} already exists.`);
    }
    await mkdir(path.dirname(entryPath(name)), { recursive: true, mode: 0o700 });
    const input = fields ? fieldsBody(fields) : notes ? `${value}\n${notes}` : (value ?? "");
    const result = await runGopass(["insert", "-f", name], input);
    if (result.code !== 0) {
      throw new Error(`PASS_FAILED: ${result.stderr.trim() || `gopass insert exited ${result.code}`}`);
    }
    return { name };
  });
}

export async function removeEntry({
  name,
}: RpcInput<typeof secretsRemove>) {
  checkedEntryName(name);
  await assertStore();
  return withWriteLock(name, async () => {
    const result = await runGopass(["rm", "-f", name]);
    if (result.code !== 0) {
      throw new Error(`PASS_FAILED: ${result.stderr.trim() || `gopass rm exited ${result.code}`}`);
    }
    return { name };
  });
}
