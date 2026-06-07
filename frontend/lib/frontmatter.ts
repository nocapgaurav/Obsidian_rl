// YAML frontmatter parsing for note content.
//
// Single source of truth for splitting `---\nyaml\n---\nbody` and turning
// the YAML block into typed Property rows for the Properties pane.

import yaml from "js-yaml";

import { Property, inferPropertyType } from "@/lib/types/properties";

// Matches a frontmatter block at the very start of the content. `js-yaml`
// will reject anything malformed and we treat that as "no frontmatter".
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export interface ParsedFrontmatter {
  // Original full content unchanged.
  raw: string;
  // The note body with the frontmatter block removed (or original if none).
  body: string;
  // Parsed properties as an ordered list — order matches YAML key order.
  properties: Property[];
  // Whether a frontmatter block was found and parsed.
  hasFrontmatter: boolean;
}

// YAML mappings require a space after the key's colon (`aliases: foo`).
// In source mode users commonly type the colon and value together
// (`aliases:foo`) and expect the property to round-trip back to the
// live preview. Without this normalization js-yaml parses the whole
// block as a single string scalar and every property silently vanishes
// from the Properties pane. We only touch line-leading `key:` where the
// next character is non-whitespace, so colons inside values (e.g.
// `time: 10:30:45`, list items, indented children) are left alone.
const KEY_COLON_NO_SPACE_RE = /^(\s*[A-Za-z_][\w-]*):(?=\S)/gm;
function normalizeKeyColonSpacing(yamlBlock: string): string {
  return yamlBlock.replace(KEY_COLON_NO_SPACE_RE, "$1: ");
}

export function parseFrontmatter(content: string | null | undefined): ParsedFrontmatter {
  const raw = content ?? "";
  const match = raw.match(FRONTMATTER_RE);

  if (!match) {
    return { raw, body: raw, properties: [], hasFrontmatter: false };
  }

  let parsed: unknown;
  try {
    parsed = yaml.load(normalizeKeyColonSpacing(match[1]));
  } catch {
    // Malformed YAML — leave it in the body so the user sees what they wrote.
    return { raw, body: raw, properties: [], hasFrontmatter: false };
  }

  const body = raw.slice(match[0].length);

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { raw, body, properties: [], hasFrontmatter: true };
  }

  const properties: Property[] = Object.entries(parsed as Record<string, unknown>).map(
    ([key, value]) => ({
      key,
      type: inferPropertyType(key, value),
      value,
    }),
  );

  return { raw, body, properties, hasFrontmatter: true };
}
