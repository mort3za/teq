// Options page: edit the match rules, auto-collect toggle, and block pacing.
// Saved to synced config and read live by the content script. Config can also
// be exported/imported as JSON for sharing, and a full backup (the parts the
// user ticks) downloaded/restored.

import {
  getConfig,
  setConfig,
  getCollected,
  getLog,
  getIgnored,
  setLists,
  DEFAULT_CONFIG,
} from "./storage.ts";
import { configPatch, makeBackup, mergeLists, parseBackup, type Part } from "./backup.ts";
import { parseWords } from "./matcher.ts";
import { watchNavCount } from "./nav.ts";
import { applyI18n, setLang, t, type Lang } from "./i18n.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const wordsEl = $<HTMLTextAreaElement>("words");
const tweetWordsEl = $<HTMLTextAreaElement>("tweetWords");
const autoCollect = $<HTMLInputElement>("autoCollect");
const langEl = $<HTMLSelectElement>("lang");
const persianNormalize = $<HTMLInputElement>("persianNormalize");
const matchHandle = $<HTMLInputElement>("matchHandle");
const autoScroll = $<HTMLInputElement>("autoScroll");
const scan = $<HTMLInputElement>("scan");
const pacing = $<HTMLInputElement>("pacing");
const maxPerHour = $<HTMLInputElement>("maxPerHour");
const maxPerDay = $<HTMLInputElement>("maxPerDay");
const scrollMaxFound = $<HTMLInputElement>("scrollMaxFound");
const status = $<HTMLElement>("status");
const exportBtn = $<HTMLButtonElement>("export");
const importBtn = $<HTMLButtonElement>("import");
const resetAdvancedBtn = $<HTMLButtonElement>("resetAdvanced");
const backupDownloadBtn = $<HTMLButtonElement>("backupDownload");
const backupRestoreBtn = $<HTMLButtonElement>("backupRestore");

function note(msg: string): void {
  status.textContent = msg;
  setTimeout(() => (status.textContent = ""), 1500);
}

async function load(): Promise<void> {
  const cfg = await getConfig();
  setLang(cfg.lang);
  applyI18n();
  langEl.value = cfg.lang;
  persianNormalize.checked = cfg.persianNormalize;
  matchHandle.checked = cfg.matchHandle;
  autoScroll.checked = cfg.autoScroll;
  wordsEl.value = cfg.words.join("\n");
  tweetWordsEl.value = cfg.tweetWords.join("\n");
  autoCollect.checked = cfg.autoCollect;
  scan.value = String(cfg.scanSeconds);
  pacing.value = String(cfg.pacingSeconds);
  maxPerHour.value = String(cfg.maxPerHour);
  maxPerDay.value = String(cfg.maxPerDay);
  scrollMaxFound.value = String(cfg.scrollMaxFound);
}

/** Round an input to a positive integer, falling back to a default. */
function normalizedSeconds(el: HTMLInputElement, fallback: number): number {
  let n = Math.round(Number(el.value));
  if (!Number.isFinite(n)) n = fallback;
  if (n < 1) n = 1;
  return n;
}

/** Round a cap input to a non-negative integer (0 = no limit). */
function normalizedCap(el: HTMLInputElement, fallback: number): number {
  let n = Math.round(Number(el.value));
  if (!Number.isFinite(n)) n = fallback;
  if (n < 0) n = 0;
  return n;
}

async function save(): Promise<void> {
  const scanSeconds = normalizedSeconds(scan, DEFAULT_CONFIG.scanSeconds);
  const pacingSeconds = normalizedSeconds(pacing, DEFAULT_CONFIG.pacingSeconds);
  const perHour = normalizedCap(maxPerHour, DEFAULT_CONFIG.maxPerHour);
  const perDay = normalizedCap(maxPerDay, DEFAULT_CONFIG.maxPerDay);
  const maxFound = normalizedCap(scrollMaxFound, DEFAULT_CONFIG.scrollMaxFound);
  scan.value = String(scanSeconds);
  pacing.value = String(pacingSeconds);
  maxPerHour.value = String(perHour);
  maxPerDay.value = String(perDay);
  scrollMaxFound.value = String(maxFound);
  await setConfig({
    words: parseWords(wordsEl.value),
    tweetWords: parseWords(tweetWordsEl.value),
    autoCollect: autoCollect.checked,
    persianNormalize: persianNormalize.checked,
    matchHandle: matchHandle.checked,
    autoScroll: autoScroll.checked,
    scanSeconds,
    pacingSeconds,
    maxPerHour: perHour,
    maxPerDay: perDay,
    scrollMaxFound: maxFound,
  });
  note(t("options.saved"));
}

/** Switch the interface language live and persist it. */
async function changeLang(): Promise<void> {
  const lang = (langEl.value === "fa" ? "fa" : "en") as Lang;
  await setConfig({ lang });
  setLang(lang);
  applyI18n();
}

langEl.addEventListener("change", () => void changeLang());
persianNormalize.addEventListener("change", () => void save());
matchHandle.addEventListener("change", () => void save());
autoScroll.addEventListener("change", () => void save());
wordsEl.addEventListener("input", () => void save());
tweetWordsEl.addEventListener("input", () => void save());
autoCollect.addEventListener("change", () => void save());
scan.addEventListener("change", () => void save());
pacing.addEventListener("change", () => void save());
maxPerHour.addEventListener("change", () => void save());
maxPerDay.addEventListener("change", () => void save());
scrollMaxFound.addEventListener("change", () => void save());

resetAdvancedBtn.addEventListener("click", async () => {
  scan.value = String(DEFAULT_CONFIG.scanSeconds);
  pacing.value = String(DEFAULT_CONFIG.pacingSeconds);
  maxPerHour.value = String(DEFAULT_CONFIG.maxPerHour);
  maxPerDay.value = String(DEFAULT_CONFIG.maxPerDay);
  await save();
});

function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Prompt for a JSON file and resolve with its text (null if cancelled). */
function pickJson(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      resolve(file ? await file.text() : null);
    });
    input.click();
  });
}

exportBtn.addEventListener("click", async () => {
  downloadJson("teq-config.json", await getConfig());
});

importBtn.addEventListener("click", async () => {
  const text = await pickJson();
  if (text == null) return;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    note(t("options.importInvalid"));
    return;
  }

  const patch = configPatch(data);
  if (!Object.keys(patch).length) {
    note(t("options.importNoSettings"));
    return;
  }

  await setConfig(patch);
  await load();
  note(t("options.imported"));
});

/** The backup parts the user ticked. */
function tickedParts(): Set<Part> {
  const boxes = document.querySelectorAll<HTMLInputElement>('input[name="backupPart"]:checked');
  return new Set([...boxes].map((b) => b.value as Part));
}

backupDownloadBtn.addEventListener("click", async () => {
  const parts = tickedParts();
  if (!parts.size) {
    note(t("options.backupNothing"));
    return;
  }
  const backup = makeBackup({
    config: parts.has("config") ? await getConfig() : undefined,
    collected: parts.has("collected") ? await getCollected() : undefined,
    blockLog: parts.has("blockLog") ? await getLog() : undefined,
    ignored: parts.has("ignored") ? await getIgnored() : undefined,
  });
  downloadJson(`teq-backup-${backup.exportedAt.slice(0, 10)}.json`, backup);
});

backupRestoreBtn.addEventListener("click", async () => {
  const parts = tickedParts();
  if (!parts.size) {
    note(t("options.backupNothing"));
    return;
  }
  const text = await pickJson();
  if (text == null) return;
  const backup = parseBackup(text);
  if (!backup) {
    note(t("options.backupInvalid"));
    return;
  }

  const config = parts.has("config") && backup.config ? backup.config : undefined;
  const incoming = {
    collected: parts.has("collected") ? backup.collected : undefined,
    blockLog: parts.has("blockLog") ? backup.blockLog : undefined,
    ignored: parts.has("ignored") ? backup.ignored : undefined,
  };
  if (!config && !incoming.collected && !incoming.blockLog && !incoming.ignored) {
    note(t("options.backupEmpty"));
    return;
  }

  if (config) await setConfig(config);
  const current = { collected: await getCollected(), blockLog: await getLog(), ignored: await getIgnored() };
  await setLists(mergeLists(current, incoming));
  await load();
  note(t("options.backupRestored"));
});

void load();
watchNavCount();
