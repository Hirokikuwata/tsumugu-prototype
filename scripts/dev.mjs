#!/usr/bin/env node
/**
 * `npm run dev` with switches for the AI (Gemini or Demo Mode), so .env does not need editing:
 *
 *   npm run dev -- --gemini        Gemini for conversation and the family features
 *   npm run dev -- --demo          no API calls at all (Demo Mode + mock adapters)
 *   npm run dev -- --mock-family   keep the AI, but mock voice cloning / photo reading (no cost)
 *   npm run dev -- --family        turn the family bridge on (FAMILY_BRIDGE_ENABLED=true)
 *   npm run dev -- --voice-mode replicate   clone the voice instead of picking a close prebuilt one
 *
 * `--provider gemini` and `--gemini true` also work. Other arguments go to `next dev`
 * (e.g. `-p 3001`). Values set here win over .env, because Next.js never overwrites
 * variables that are already in the environment.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const PROVIDERS = ["gemini", "demo"];
const FALSY = new Set(["false", "0", "no", "off"]);
const BOOL = new Set(["true", "1", "yes", "on", ...FALSY]);

const overrides = {};
const passthrough = [];
const args = process.argv.slice(2);

/** Reads an optional true/false after a flag (`--gemini true`). */
function flagValue(i) {
  const next = args[i + 1]?.toLowerCase();
  if (next && BOOL.has(next)) return { on: !FALSY.has(next), used: 1 };
  return { on: true, used: 0 };
}

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  const [name, inline] = arg.split("=", 2);
  const key = name.replace(/^--/, "").toLowerCase();

  if (arg.startsWith("--") && key === "provider") {
    const value = (inline ?? args[++i] ?? "").toLowerCase();
    if (!PROVIDERS.includes(value)) fail(`--provider は ${PROVIDERS.join(" / ")} のどれかです（指定：${value || "なし"}）`);
    overrides.provider = value;
  } else if (arg.startsWith("--") && PROVIDERS.includes(key)) {
    const v = inline !== undefined ? { on: !FALSY.has(inline.toLowerCase()), used: 0 } : flagValue(i);
    i += v.used;
    if (v.on) overrides.provider = key;
  } else if (arg.startsWith("--") && key === "voice-mode") {
    const value = (inline ?? args[++i] ?? "").toLowerCase();
    if (value !== "match" && value !== "replicate") fail(`--voice-mode は match / replicate のどちらかです（指定：${value || "なし"}）`);
    overrides.voiceMode = value;
  } else if (arg.startsWith("--") && (key === "mock-family" || key === "family")) {
    const v = inline !== undefined ? { on: !FALSY.has(inline.toLowerCase()), used: 0 } : flagValue(i);
    i += v.used;
    overrides[key] = v.on;
  } else {
    passthrough.push(arg);
  }
}

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const env = process.env;
if (overrides.provider === "demo") {
  env.LLM_PROVIDER = "demo";
  env.FAMILY_VOICE_PROVIDER = "mock";
  env.FAMILY_AVATAR_PROVIDER = "mock";
} else if (overrides.provider) {
  env.LLM_PROVIDER = overrides.provider;
  env.FAMILY_VOICE_PROVIDER = "gemini";
  env.FAMILY_AVATAR_PROVIDER = "gemini";
}
if (overrides["mock-family"] === true) {
  env.FAMILY_VOICE_PROVIDER = "mock";
  env.FAMILY_AVATAR_PROVIDER = "mock";
}
if (overrides.family !== undefined) env.FAMILY_BRIDGE_ENABLED = String(overrides.family);
if (overrides.voiceMode) env.FAMILY_VOICE_MODE = overrides.voiceMode;

// Load .env the same way Next.js does (existing variables are kept), to show the result.
require("@next/env").loadEnvConfig(root, true, { info: () => {}, error: console.error });

const has = (name) => !!env[name]?.trim();
const provider = env.LLM_PROVIDER?.trim().toLowerCase();
if (provider === "gemini" && !has("GEMINI_API_KEY")) fail("Gemini を選びましたが、.env の GEMINI_API_KEY が空です。");

const conversation =
  provider === "demo"
    ? "Demo Mode（APIは呼びません）"
    : has("GEMINI_API_KEY")
      ? "gemini"
      : "Demo Mode（キーなし）";
const familyAdapter = (name) => {
  const v = env[name]?.trim().toLowerCase();
  if (v === "mock" || !has("GEMINI_API_KEY")) return "mock";
  return "gemini";
};

console.log(`
  会話のAI     : ${conversation}
  家族キャラ   : ${env.FAMILY_BRIDGE_ENABLED === "true" ? "有効" : "無効（--family で有効）"}
  声の方式     : ${env.FAMILY_VOICE_MODE === "replicate" ? "複製（replicate）" : `近い既製の声を選ぶ（match）${existsSync(path.join(root, "public", "voice-samples", "catalog.json")) ? "" : " ※見本なし：npm run voices:catalog"}`}
  音声合成     : ${familyAdapter("FAMILY_VOICE_PROVIDER")}
  写真の読み取り: ${familyAdapter("FAMILY_AVATAR_PROVIDER")}
`);

const next = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "next.cmd" : "next");
const child = spawn(next, ["dev", ...passthrough], { stdio: "inherit", env });
child.on("exit", (code, signal) => (signal ? process.kill(process.pid, signal) : process.exit(code ?? 0)));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
