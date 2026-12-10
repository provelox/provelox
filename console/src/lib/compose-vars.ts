import { parse } from 'yaml';

/** A `${VAR}` reference found in a compose file. */
export interface ComposeVariable {
  key: string;
  /** From ${VAR:-default} / ${VAR-default} */
  default?: string;
  /** From ${VAR:?message} / ${VAR?message}: the file refuses to deploy without it */
  required: boolean;
  /** From the message of ${VAR:?...}: "at least 32 characters", or "openssl rand -hex 32" (the recipe names the length) */
  minLength?: number;
  /** Holds a compose secret's value: named by a top-level secret's "environment", not written as ${VAR} */
  secret?: boolean;
}

// A dollar that follows another is the second half of an escaped "$$", never the start of a reference
const REF =
  /(?<!\$)\$(?:\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-+?])([^}]*))?\}|([A-Za-z_][A-Za-z0-9_]*))/g;

/**
 * The variables a compose file asks for, in order of first use. "$$" is a literal dollar and is skipped. A
 * variable referenced several times is reported once: it keeps a default if any reference gave one, and is
 * required if any reference requires it.
 */
export function extractVariables(compose: string): ComposeVariable[] {
  const found = new Map<string, ComposeVariable>();
  for (const m of compose.matchAll(REF)) {
    const key = (m[1] ?? m[4]) as string;
    const op = m[2];
    const arg = m[3];
    const cur = found.get(key) ?? { key, required: false };
    if ((op === ':-' || op === '-') && cur.default === undefined)
      cur.default = arg ?? '';
    if (op === ':?' || op === '?') {
      cur.required = true;
      const n =
        Number(/at least (\d+) char/i.exec(arg ?? '')?.[1]) ||
        Number(/rand -hex (\d+)/.exec(arg ?? '')?.[1]);
      if (n > 0) cur.minLength = Math.max(cur.minLength ?? 0, n);
    }
    found.set(key, cur);
  }
  // A compose secret takes its value from the variable its "environment" names. Optional here: left blank on an update,
  // the secret the service has is kept (the API does the same).
  for (const key of secretSourceVariables(compose)) {
    found.set(key, {
      ...(found.get(key) ?? { key, required: false }),
      secret: true,
    });
  }
  return [...found.values()];
}

export interface ComposeSecretRef {
  /** The service that mounts it */
  service: string;
  /** The file it becomes under /run/secrets */
  name: string;
  /** The variable its value comes from */
  variable: string;
}

/** Which service mounts which compose secret, and the variable each one takes its value from. Empty when the file is not valid YAML yet. */
export function composeSecretRefs(compose: string): ComposeSecretRef[] {
  let root: unknown;
  try {
    root = parse(compose, { maxAliasCount: 100 });
  } catch {
    return [];
  }
  const r = root as { services?: unknown; secrets?: unknown } | null;
  const sources = new Map<string, string>();
  if (r?.secrets && typeof r.secrets === 'object' && !Array.isArray(r.secrets))
    for (const [name, def] of Object.entries(r.secrets)) {
      const env = (def as { environment?: unknown } | null)?.environment;
      if (typeof env === 'string') sources.set(name, env);
    }
  if (
    !r?.services ||
    typeof r.services !== 'object' ||
    Array.isArray(r.services)
  )
    return [];
  const out: ComposeSecretRef[] = [];
  for (const [service, def] of Object.entries(r.services)) {
    const list = (def as { secrets?: unknown } | null)?.secrets;
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const long =
        entry && typeof entry === 'object'
          ? (entry as Record<string, unknown>)
          : {};
      const source = typeof entry === 'string' ? entry : long.source;
      if (typeof source !== 'string') continue;
      const variable = sources.get(source);
      if (!variable) continue;
      const target = typeof long.target === 'string' ? long.target : source;
      out.push({
        service,
        name: target.replace(/^\/run\/secrets\//, ''),
        variable,
      });
    }
  }
  return out;
}

/** The variables that hold the values of a file's top-level secrets; none when the file is not valid YAML yet. */
function secretSourceVariables(compose: string): string[] {
  let root: unknown;
  try {
    root = parse(compose, { maxAliasCount: 100 });
  } catch {
    return [];
  }
  const secrets = (root as { secrets?: unknown } | null)?.secrets;
  if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets))
    return [];
  return Object.values(secrets)
    .map((def) => (def as { environment?: unknown } | null)?.environment)
    .filter(
      (v): v is string => typeof v === 'string' && /^[A-Za-z_]\w*$/.test(v),
    );
}

/**
 * For each variable, the services whose definition mentions it, in file order. Anything the file cannot be read
 * for (a syntax error, a reference outside `services:`) is left out, and the caller shows it ungrouped.
 */
export function variableServices(compose: string): Record<string, string[]> {
  let root: unknown;
  try {
    root = parse(compose, { maxAliasCount: 100 });
  } catch {
    return {};
  }
  const services = (root as { services?: unknown } | null)?.services;
  if (!services || typeof services !== 'object' || Array.isArray(services))
    return {};
  const out: Record<string, string[]> = {};
  for (const [name, def] of Object.entries(services)) {
    for (const v of extractVariables(JSON.stringify(def ?? ''))) {
      (out[v.key] ??= []).push(name);
    }
  }
  return out;
}

/** What the file says about a variable under its top-level `x-provelox.variables` (the API enforces it too). */
export interface VariableDeclaration {
  label?: string;
  description?: string;
  default?: string;
  secret?: boolean;
  minLength?: number;
}

/**
 * YAML needs a space after the colon: `{secret:true}` is one key, named "secret:true", with nothing after it. People
 * write it that way anyway, so a key that is really `name:value` is split back into what was meant. The API does the
 * same (api/src/projects/declaration.ts), so the form and the deploy agree on what a file says.
 */
export function expandCompactKeys(
  declaration: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(declaration)) {
    const m = value == null ? /^([A-Za-z_][\w-]*):(\S.*)$/.exec(key) : null;
    if (!m) {
      out[key] = value;
      continue;
    }
    const raw = m[2].trim();
    out[m[1]] =
      raw === 'true'
        ? true
        : raw === 'false'
          ? false
          : /^-?\d+$/.test(raw)
            ? Number(raw)
            : raw.replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** The declarations of a compose file; none (never an error) when the file is not valid YAML yet, as while it is being typed. */
export function declaredVariables(
  compose: string,
): Record<string, VariableDeclaration> {
  let root: unknown;
  try {
    root = parse(compose, { maxAliasCount: 100 });
  } catch {
    return {};
  }
  const vars = (root as { 'x-provelox'?: { variables?: unknown } } | null)?.[
    'x-provelox'
  ]?.variables;
  if (!vars || typeof vars !== 'object' || Array.isArray(vars)) return {};
  const out: Record<string, VariableDeclaration> = {};
  for (const [key, d] of Object.entries(vars)) {
    if (!d || typeof d !== 'object') continue;
    const r = expandCompactKeys(d as Record<string, unknown>);
    const text = (k: string) =>
      typeof r[k] === 'string' ? (r[k] as string) : undefined;
    out[key] = {
      label: text('label'),
      description: text('description'),
      default: text('default'),
      secret: r.secret === true || r.kind === 'secret',
      minLength:
        typeof r.minLength === 'number' && r.minLength > 0
          ? r.minLength
          : undefined,
    };
  }
  return out;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A random password that is easy to copy: no look-alike characters, no punctuation that shells or URLs mangle. */
export function generateSecret(length = 24): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  // 256 is not a multiple of the alphabet size: drop the biased tail instead of using modulo on it
  const limit = 256 - (256 % ALPHABET.length);
  let out = '';
  for (const b of bytes) if (b < limit) out += ALPHABET[b % ALPHABET.length];
  return out.length === length
    ? out
    : out + generateSecret(length - out.length);
}
