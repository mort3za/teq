// Full backup file (config + collected list + block log + ignored list) and the
// pure logic to validate and merge it back. No DOM/chrome — unit-testable.
// Kept apart from the Options page's config-only JSON, which people share:
// a full backup holds the block history.

import type { CollectedUser, Config, IgnoredUser, LogEntry } from "./storage.ts";

export const BACKUP_FORMAT = "teq-backup";
export const BACKUP_VERSION = 1;

export interface Lists {
  collected: CollectedUser[];
  blockLog: LogEntry[];
  ignored: IgnoredUser[];
}

/** The parts a backup can hold; the user picks which ones go in. */
export type Part = "config" | keyof Lists;
export const PARTS: Part[] = ["config", "collected", "blockLog", "ignored"];

export interface Backup extends Partial<Lists> {
  format: typeof BACKUP_FORMAT;
  version: number;
  /** ISO time the file was made. */
  exportedAt: string;
  config?: Partial<Config>;
}

/** Build a backup holding only the parts given. */
export function makeBackup(
  parts: { config?: Config } & Partial<Lists>,
  now = new Date(),
): Backup {
  const backup: Backup = { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString() };
  if (parts.config) backup.config = parts.config;
  // The in-progress flag belongs to a live run, not to a backup.
  if (parts.collected) backup.collected = parts.collected.map(({ blocking: _, ...u }) => u);
  if (parts.blockLog) backup.blockLog = parts.blockLog;
  if (parts.ignored) backup.ignored = parts.ignored;
  return backup;
}

/** The recognized, sanitized settings in `data` (unknown keys and bad values dropped). */
export function configPatch(data: unknown): Partial<Config> {
  const d = (data ?? {}) as Record<string, unknown>;
  const patch: Partial<Config> = {};
  const strings = (v: unknown) => (Array.isArray(v) ? v.map(String) : undefined);
  const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
  const int = (v: unknown, min: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.round(v)) : undefined;

  const set = <K extends keyof Config>(key: K, value: Config[K] | undefined) => {
    if (value !== undefined) patch[key] = value;
  };
  set("words", strings(d.words));
  set("tweetWords", strings(d.tweetWords));
  set("autoCollect", bool(d.autoCollect));
  set("persianNormalize", bool(d.persianNormalize));
  set("matchHandle", bool(d.matchHandle));
  set("autoScroll", bool(d.autoScroll));
  if (d.lang === "en" || d.lang === "fa") patch.lang = d.lang;
  set("scanSeconds", int(d.scanSeconds, 1));
  set("pacingSeconds", int(d.pacingSeconds, 1));
  set("maxPerHour", int(d.maxPerHour, 0));
  set("maxPerDay", int(d.maxPerDay, 0));
  set("scrollMaxFound", int(d.scrollMaxFound, 0));
  return patch;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const handleOf = (v: unknown) => str(v).trim().replace(/^@/, "");
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];

/** Parse a backup file's JSON. Returns null when it is not a Teq backup.
 * A part is present in the result only when the file holds it. */
export function parseBackup(text: string): ({ config?: Partial<Config> } & Partial<Lists>) | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || data.format !== BACKUP_FORMAT) return null;
  const out: { config?: Partial<Config> } & Partial<Lists> = {};

  if (data.config && typeof data.config === "object") out.config = configPatch(data.config);

  if (Array.isArray(data.collected)) {
    out.collected = [];
    for (const u of list(data.collected)) {
      const handle = handleOf(u.handle);
      if (!handle) continue;
      const user: CollectedUser = { handle, name: str(u.name), reason: str(u.reason) };
      if (str(u.lang)) user.lang = str(u.lang);
      if (str(u.tweet)) user.tweet = str(u.tweet);
      out.collected.push(user);
    }
  }

  if (Array.isArray(data.blockLog)) {
    out.blockLog = [];
    for (const e of list(data.blockLog)) {
      const handle = handleOf(e.handle);
      if (!handle || !isTime(e.at)) continue;
      out.blockLog.push({ handle, name: str(e.name), at: e.at, reason: str(e.reason) });
    }
  }

  if (Array.isArray(data.ignored)) {
    out.ignored = [];
    for (const u of list(data.ignored)) {
      const handle = handleOf(u.handle);
      if (!handle || !isTime(u.at)) continue;
      out.ignored.push({ handle, name: str(u.name), at: u.at });
    }
  }

  return out;
}

/** Append `incoming` items whose key is not in `current` (current wins). */
function union<T>(current: T[], incoming: T[], key: (x: T) => string): T[] {
  const seen = new Set(current.map(key));
  const out = [...current];
  for (const x of incoming) {
    const k = key(x);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out;
}

const lower = (u: { handle: string }) => u.handle.toLowerCase();

/** Merge restored lists into the current ones; nothing current is lost. Only
 * the lists present in `incoming` are returned. The block log stays newest first. */
export function mergeLists(current: Lists, incoming: Partial<Lists>): Partial<Lists> {
  const out: Partial<Lists> = {};
  if (incoming.collected) out.collected = union(current.collected, incoming.collected, lower);
  if (incoming.ignored) out.ignored = union(current.ignored, incoming.ignored, lower);
  if (incoming.blockLog) {
    out.blockLog = union(current.blockLog, incoming.blockLog, (e) => `${lower(e)} ${e.at}`).sort(
      (a, b) => b.at - a.at,
    );
  }
  return out;
}
