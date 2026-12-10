// Tag library loader for production tagging. Same shape as the research loader
// (research/annotation-competition/src/library.mjs) so prompt.mjs / parse.mjs are unchanged.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const DIMENSIONS = ["theme", "rhetoric", "technique"];
export const DIMENSION_ZH = { theme: "主题", rhetoric: "修辞", technique: "描写手法" };
export const DEFAULT_LIBRARY_FILE = "database/tag-library/tag-library.ac1.1.json";

export function normalizeForMatch(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[“”„‟"「」『』]/g, '"')
    .replace(/[‘’‚‛']/g, "'");
}

export function loadLibrary(file = DEFAULT_LIBRARY_FILE) {
  const text = readFileSync(file, "utf8");
  const raw = JSON.parse(text);
  const byCode = new Map();
  const byId = new Map();
  for (const dimension of DIMENSIONS) {
    for (const tag of raw.dimensions[dimension]) {
      if (byCode.has(tag.code)) throw new Error(`duplicate tag code ${tag.code}`);
      if (byId.has(tag.id)) throw new Error(`duplicate tag id ${tag.id}`);
      byCode.set(tag.code, tag);
      byId.set(tag.id, tag);
    }
  }
  return {
    version: raw.library_version,
    sha256: createHash("sha256").update(text).digest("hex"),
    dimensions: raw.dimensions,
    byCode,
    byId,
  };
}
