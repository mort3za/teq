import { test, expect } from "bun:test";
import { configPatch, makeBackup, mergeLists, parseBackup, type Lists } from "./backup.ts";
import { DEFAULT_CONFIG } from "./storage.ts";

const lists: Lists = {
  collected: [{ handle: "alice", name: "Alice", reason: "🚀", blocking: true }],
  blockLog: [{ handle: "bob", name: "Bob", at: 2000, reason: "crypto" }],
  ignored: [{ handle: "carol", name: "Carol", at: 1000 }],
};

test("makeBackup → parseBackup round-trips config and lists", () => {
  const cfg = { ...DEFAULT_CONFIG, words: ["crypto"], lang: "fa" as const };
  const file = JSON.stringify(makeBackup({ config: cfg, ...lists }, new Date(0)));
  const parsed = parseBackup(file)!;
  expect(parsed.config).toEqual(cfg);
  expect(parsed.blockLog).toEqual(lists.blockLog);
  expect(parsed.ignored).toEqual(lists.ignored);
  // the live-run flag is not kept
  expect(parsed.collected).toEqual([{ handle: "alice", name: "Alice", reason: "🚀" }]);
});

test("a backup holds only the chosen parts", () => {
  const backup = makeBackup({ ignored: lists.ignored });
  expect(Object.keys(backup).sort()).toEqual(["exportedAt", "format", "ignored", "version"]);
  expect(parseBackup(JSON.stringify(backup))).toEqual({ ignored: lists.ignored });
});

test("parseBackup rejects bad JSON and non-backup files", () => {
  expect(parseBackup("{not json")).toBeNull();
  expect(parseBackup(JSON.stringify({ words: ["a"] }))).toBeNull(); // a config-only export
});

test("parseBackup drops invalid entries and strips a leading @", () => {
  const parsed = parseBackup(
    JSON.stringify({
      format: "teq-backup",
      collected: [{ handle: "@dave" }, { handle: "" }, null, "x"],
      blockLog: [{ handle: "eve", at: "yesterday" }, { handle: "frank", at: 5 }],
      ignored: [{ name: "no handle", at: 1 }],
    }),
  )!;
  expect(parsed.collected).toEqual([{ handle: "dave", name: "", reason: "" }]);
  expect(parsed.blockLog).toEqual([{ handle: "frank", name: "", at: 5, reason: "" }]);
  expect(parsed.ignored).toEqual([]);
  expect(parsed.config).toBeUndefined();
});

test("configPatch keeps only recognized, sane values", () => {
  expect(
    configPatch({ words: [1, "a"], lang: "zz", scanSeconds: 0.2, maxPerDay: -5, autoScroll: "yes", junk: 1 }),
  ).toEqual({ words: ["1", "a"], scanSeconds: 1, maxPerDay: 0 });
});

test("mergeLists keeps current items, adds new ones, and sorts the log newest first", () => {
  const incoming: Lists = {
    collected: [{ handle: "ALICE", name: "other", reason: "" }, { handle: "zed", name: "Zed", reason: "x" }],
    blockLog: [
      { handle: "BOB", name: "Bob", at: 2000, reason: "crypto" }, // same block → duplicate
      { handle: "bob", name: "Bob", at: 3000, reason: "crypto" }, // blocked again later
    ],
    ignored: [{ handle: "carol", name: "C", at: 9 }],
  };
  const merged = mergeLists(lists, incoming);
  expect(merged.collected!.map((u) => u.handle)).toEqual(["alice", "zed"]);
  expect(merged.collected![0]!.name).toBe("Alice");
  expect(merged.blockLog!.map((e) => e.at)).toEqual([3000, 2000]);
  expect(merged.ignored).toEqual(lists.ignored);
});

test("mergeLists returns only the lists the backup holds", () => {
  expect(Object.keys(mergeLists(lists, { ignored: [] }))).toEqual(["ignored"]);
});
