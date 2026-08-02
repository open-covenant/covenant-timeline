import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { TextDecoder } from "node:util";
import { parseStrictJson } from "../strict-json.mjs";

const decoder = new TextDecoder("utf-8", { fatal: true });
const defaultLimit = 4 * 1024 * 1024;

export function digestBytes(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

export function canonicalJson(value) {
  if (value === null || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new TypeError("JSON number must be finite");
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (typeof value === "object" && value !== undefined) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  throw new TypeError(`unsupported JSON value ${typeof value}`);
}

export function digestValue(value) {
  return digestBytes(Buffer.from(canonicalJson(value), "utf8"));
}

export function jsonLinesBytes(records) {
  return Buffer.from(`${records.map(canonicalJson).join("\n")}\n`, "utf8");
}

export async function readBoundedBytes(path, limit = defaultLimit) {
  const details = await stat(path, { bigint: true });
  if (!details.isFile()) throw new Error(`${path}: expected a regular file`);
  if (details.size > BigInt(limit)) {
    throw new Error(`${path}: file exceeds ${limit} bytes`);
  }
  const bytes = await readFile(path);
  if (bytes.length > limit)
    throw new Error(`${path}: file exceeds ${limit} bytes`);
  return bytes;
}

export async function readStrictJsonArtifact(path, limit) {
  const bytes = await readBoundedBytes(path, limit);
  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    throw new Error(`${path}: file is not valid UTF-8`);
  }
  return {
    bytes,
    digest: digestBytes(bytes),
    value: parseStrictJson(text, path),
  };
}

export async function readJsonLinesArtifact(path, limit) {
  const bytes = await readBoundedBytes(path, limit);
  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    throw new Error(`${path}: file is not valid UTF-8`);
  }
  if (!text.endsWith("\n")) throw new Error(`${path}: missing trailing LF`);
  const lines = text.slice(0, -1).split("\n");
  if (lines.some((line) => line.length === 0)) {
    throw new Error(`${path}: blank JSONL line`);
  }
  return {
    bytes,
    digest: digestBytes(bytes),
    records: lines.map((line, index) =>
      parseStrictJson(line, `${path}:${index + 1}`),
    ),
  };
}

export function assertProbabilityMap(value, expectedIds, label) {
  const actualIds = Object.keys(value).sort();
  const wantedIds = [...expectedIds].sort();
  if (canonicalJson(actualIds) !== canonicalJson(wantedIds)) {
    throw new Error(`${label}: keys do not match the declared IDs`);
  }
  const total = Object.values(value).reduce((sum, entry) => sum + entry, 0);
  if (Math.abs(total - 1) > 1e-9) {
    throw new Error(`${label}: probabilities must sum to one`);
  }
}

export function assertUniqueIds(values, label) {
  const ids = values.map(({ id }) => id);
  if (new Set(ids).size !== ids.length)
    throw new Error(`${label}: duplicate ID`);
  return ids;
}

export function totalVariation(left, right, ids) {
  return ids.reduce((sum, id) => sum + Math.abs(left[id] - right[id]), 0) / 2;
}

export function mean(values) {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
