import { z } from 'zod';

import type { ClientToolWireDef } from '../../../services/client-tools/types.js';

export const DESKTOP_DISCOVER = 'DesktopListTools';
export const DESKTOP_INVOKE = 'DesktopCallTool';
const CORE = new Set(['VeraMcpListTools', 'VeraMcpCallTool']);
export type DesktopOperation =
  | { kind: 'discovery'; name: typeof DESKTOP_DISCOVER; args: Record<string, unknown> }
  | { kind: 'tool'; name: string; args: Record<string, unknown> };
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const signature = (def: ClientToolWireDef) => JSON.stringify(def);
export function desktopGatewayDefinitions(): ClientToolWireDef[] {
  return [
    {
      name: DESKTOP_DISCOVER,
      description:
        'Other desktop tools are loaded on demand. Search enabled names/descriptions. A focused query returns exact schemas; an empty query returns summaries unless includeSchemas=true. Paginate with nextOffset; inspect schemaUnavailable. Discovery grants no execution permission.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', maxLength: 200 },
          includeSchemas: { type: 'boolean' },
          limit: { type: 'integer', minimum: 1, maximum: 20 },
          offset: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
    },
    {
      name: DESKTOP_INVOKE,
      description:
        'Invoke one exact enabled desktop tool using its discovered schema. The actual tool is validated, approved, scheduled and audited by the normal desktop pipeline. No arbitrary shell/ERP/remote fallback or approval bypass. Do not retry uncertain writes.',
      parameters: {
        type: 'object',
        properties: {
          toolName: { type: 'string', minLength: 1, maxLength: 128 },
          args: { type: 'object', additionalProperties: true },
        },
        required: ['toolName', 'args'],
        additionalProperties: false,
      },
    },
  ];
}

/** Session-private catalog. Discovery cannot expand the original tool grant.
 * No handler functions, credentials, filesystem state or global context stored. */
export class DesktopToolCatalog {
  readonly progressive: boolean;
  private readonly entries = new Map<string, ClientToolWireDef>();
  private readonly validators = new Map<string, z.ZodType>();
  private readonly signatures = new Map<string, string>();
  constructor(definitions: ClientToolWireDef[], enabled = true) {
    for (const definition of definitions) {
      if (
        [DESKTOP_DISCOVER, DESKTOP_INVOKE].includes(definition.name) ||
        this.entries.has(definition.name)
      )
        throw Error('DESKTOP_CATALOG_NAME_COLLISION');
      this.entries.set(definition.name, structuredClone(definition));
      this.signatures.set(definition.name, signature(definition));
    }
    // Thin/explicitly restricted toolsets keep direct exposure: a gateway would
    // add overhead without meaningful savings. All original restrictions remain.
    this.progressive = enabled && definitions.length > CORE.size + 2;
  }
  bootstrap(): ClientToolWireDef[] {
    const all = [...this.entries.values()].map((d) => structuredClone(d));
    return this.progressive
      ? [...all.filter((d) => CORE.has(d.name)), ...desktopGatewayDefinitions()]
      : all;
  }
  private current(name: string, live: ClientToolWireDef[]): ClientToolWireDef {
    const expected = this.entries.get(name),
      actual = live.find((d) => d.name === name);
    if (!expected || !actual)
      throw Error('DESKTOP_TOOL_UNAVAILABLE: target is not enabled in this session.');
    if (this.signatures.get(name) !== signature(actual))
      throw Error('DESKTOP_TOOL_CHANGED: inspect a new session catalog before execution.');
    return expected;
  }
  validate(name: string, args: unknown, live: ClientToolWireDef[]): Record<string, unknown> {
    const definition = this.current(name, live);
    if (!object(args)) throw Error('DESKTOP_TOOL_ARGUMENTS_INVALID: args must be an object.');
    let validator = this.validators.get(name);
    if (!validator) {
      try {
        validator = z.fromJSONSchema(
          definition.parameters as Parameters<typeof z.fromJSONSchema>[0],
        );
        this.validators.set(name, validator);
      } catch {
        throw Error('DESKTOP_TOOL_SCHEMA_UNSUPPORTED: no operation was executed.');
      }
    }
    // Validate without applying coercion/defaults/stripping: approval identity and
    // native handler argument semantics must remain those of the submitted JSON.
    if (!validator.safeParse(args).success)
      throw Error('DESKTOP_TOOL_ARGUMENTS_INVALID: inspect the discovered target schema.');
    return args;
  }
  resolve(name: string, input: unknown, live: ClientToolWireDef[]): DesktopOperation {
    if (name === DESKTOP_DISCOVER && this.progressive) {
      if (
        !object(input) ||
        Object.keys(input).some(
          (k) => !['query', 'includeSchemas', 'limit', 'offset'].includes(k),
        ) ||
        (input.query !== undefined &&
          (typeof input.query !== 'string' || input.query.length > 200)) ||
        (input.includeSchemas !== undefined && typeof input.includeSchemas !== 'boolean') ||
        (input.limit !== undefined &&
          (!Number.isInteger(input.limit) ||
            Number(input.limit) < 1 ||
            Number(input.limit) > 20)) ||
        (input.offset !== undefined &&
          (!Number.isInteger(input.offset) || Number(input.offset) < 0))
      )
        throw Error('DESKTOP_DISCOVERY_ARGUMENTS_INVALID');
      return { kind: 'discovery', name: DESKTOP_DISCOVER, args: input };
    }
    if (name === DESKTOP_INVOKE && this.progressive) {
      if (
        !object(input) ||
        Object.keys(input).some((k) => !['toolName', 'args'].includes(k)) ||
        typeof input.toolName !== 'string' ||
        input.toolName.length > 128
      )
        throw Error('DESKTOP_INVOKE_ARGUMENTS_INVALID');
      const args = this.validate(input.toolName, input.args, live);
      return { kind: 'tool', name: input.toolName, args };
    }
    // Normal direct/core tools retain SDK validation; also ensure the session
    // still has this definition. Hidden names are never directly registered.
    this.current(name, live);
    if (!object(input)) throw Error('DESKTOP_TOOL_ARGUMENTS_INVALID');
    return { kind: 'tool', name, args: input };
  }
  discovery(args: Record<string, unknown>, live: ClientToolWireDef[]): string {
    const query = String(args.query ?? '').toLowerCase(),
      schemas = args.includeSchemas ?? Boolean(query),
      offset = Number(args.offset ?? 0),
      limit = Number(args.limit ?? 10);
    const liveSignatures = new Map(live.map((d) => [d.name, signature(d)]));
    const available = [...this.entries.values()]
      .filter(
        (d) =>
          liveSignatures.get(d.name) === this.signatures.get(d.name) &&
          `${d.name} ${d.description}`.toLowerCase().includes(query),
      )
      .sort(
        (a, b) => Number(b.name.toLowerCase() === query) - Number(a.name.toLowerCase() === query),
      );
    const tools: Array<ClientToolWireDef | { name: string; description: string }> = [],
      schemaUnavailable: Array<Record<string, string>> = [];
    let skipped = 0;
    const encode = () =>
      JSON.stringify({
        count: available.length,
        offset,
        returned: tools.length,
        truncated: offset + tools.length + skipped < available.length,
        nextOffset:
          offset + tools.length + skipped < available.length
            ? offset + tools.length + skipped
            : null,
        includeSchemas: schemas,
        executionAuthorized: false,
        schemaUnavailable,
        tools,
      });
    for (const d of available.slice(offset, offset + limit)) {
      tools.push(schemas ? structuredClone(d) : { name: d.name, description: d.description });
      if (encode().length <= 24000) continue;
      tools.pop();
      if (!tools.length) {
        skipped = 1;
        schemaUnavailable.push({
          toolName: d.name,
          code: 'SCHEMA_EXCEEDS_DISCOVERY_BUDGET',
          reason: 'Not truncated. Do not guess an unreadable schema.',
        });
      }
      break;
    }
    return encode();
  }
}
