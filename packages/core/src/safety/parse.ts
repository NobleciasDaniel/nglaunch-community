import { type Node, type ParseError, parseTree, printParseErrorCode, visit } from 'jsonc-parser';
import { parse as parseYamlLib } from 'yaml';
import { NgLaunchError } from '../errors.js';
import { parseJsonSafe, sanitize } from './json.js';

export { parseJsonSafe };

/** Parses JSON with comments/trailing commas (tsconfig, angular.json variants) without prototype pollution. */
export function parseJsoncSafe(text: string, maxDepth = 256, label = 'input'): unknown {
  const errors: ParseError[] = [];
  const tree = parseTree(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, errors, {
    allowTrailingComma: true,
    disallowComments: false,
    allowEmptyContent: false,
  });
  if (!tree || errors.length > 0) {
    const first = errors[0];
    const detail = first ? `${printParseErrorCode(first.error)} at offset ${first.offset}` : 'empty content';
    throw new NgLaunchError('E_PARSE', `Invalid JSON/JSONC in ${label}: ${detail}`);
  }
  return nodeToValue(tree, maxDepth, 0);
}

function nodeToValue(node: Node, maxDepth: number, depth: number): unknown {
  if (depth > maxDepth)
    throw new NgLaunchError('E_INPUT_TOO_LARGE', `Input nesting exceeds ${maxDepth} levels`);
  switch (node.type) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const prop of node.children ?? []) {
        const [k, v] = prop.children ?? [];
        if (!k || typeof k.value !== 'string' || !v) continue;
        if (k.value === '__proto__' || k.value === 'constructor' || k.value === 'prototype') continue;
        Object.defineProperty(out, k.value, {
          value: nodeToValue(v, maxDepth, depth + 1),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return out;
    }
    case 'array':
      return (node.children ?? []).map((c) => nodeToValue(c, maxDepth, depth + 1));
    default:
      return node.value;
  }
}

/** Parses YAML with alias expansion limits (billion-laughs) and no custom tags; output is sanitized plain data. */
export function parseYamlSafe(text: string, maxDepth = 256, label = 'input'): unknown {
  let raw: unknown;
  try {
    raw = parseYamlLib(text, { maxAliasCount: 100, prettyErrors: false, uniqueKeys: false, customTags: [] });
  } catch (e) {
    throw new NgLaunchError('E_PARSE', `Invalid YAML in ${label}: ${(e as Error).message.split('\n')[0]}`);
  }
  return sanitize(raw, maxDepth);
}

/** Evidence is strict JSON. Refuse ambiguous keys before JSON.parse can discard them. */
export function parseContractJson(text: string): unknown {
  if (Buffer.byteLength(text) > 1024 * 1024)
    throw new NgLaunchError('E_INPUT_TOO_LARGE', 'Observation documents are limited to 1 MiB each');
  const frames: Set<string>[] = [];
  function invalid(): never {
    throw new NgLaunchError('E_SCHEMA', 'Invalid observation JSON or duplicate property');
  }
  function open() {
    if (frames.length >= 16) throw new NgLaunchError('E_INPUT_TOO_LARGE', 'Observation depth exceeds 16');
    frames.push(new Set());
  }
  function close() {
    frames.pop();
  }
  const body = text.replace(/^\uFEFF/, '');
  visit(
    body,
    {
      onObjectBegin: open,
      onArrayBegin: open,
      onArrayEnd: close,
      onObjectEnd: close,
      onObjectProperty(name) {
        const frame = frames.at(-1)!;
        if (frame.has(name) || ['__proto__', 'prototype', 'constructor'].includes(name)) invalid();
        frame.add(name);
      },
      onError: invalid,
    },
    { disallowComments: true, allowTrailingComma: false },
  );
  try {
    return parseJsonSafe(body, 16);
  } catch {
    return invalid();
  }
}
