import { readWithDeadline } from '../../../services/letta-runtime/read-deadline.js';

const marker = '\n\nNative Vera capabilities for this turn (discovery hints, not access grants):';
const footer =
  'Search VeraMcpListTools with an exact name below; use its returned name and schema with VeraMcpCallTool. More tools are discoverable.';
const maxHintChars = 2_100;
const nativeSlug = 'vera_native';

// Only fixed first-party labels and names can enter the model-facing summary.
// Desktop chat has no bound email-webhook context, even if a tool is listed.
const groups = [
  [
    'Zoho email',
    [
      'vera_search_emails',
      'vera_get_email',
      'vera_list_email_attachments',
      'vera_ensure_email_tag',
      'vera_generate_email_draft',
    ],
  ],
  [
    'Processed-email registry and notes',
    ['vera_get_processed_email', 'vera_save_processed_email', 'vera_update_processed_email_note'],
  ],
  ['Schedules and webhooks', ['vera_list_schedules', 'vera_create_webhook']],
  ['Channels and contacts', ['vera_list_channels', 'vera_find_team_member_contact']],
  ['Knowledge', ['vera_search_knowledge']],
  ['Skills', ['vera_list_trusted_skills']],
  ['Remote environments', ['vera_list_remote_environments']],
  ['Agent directory', ['vera_list_accessible_organization_agents']],
  ['Dashboards', ['vera_list_personal_dashboards']],
  ['Attachments and artifacts', ['vera_get_email_attachment', 'vera_read_artifact']],
  ['Sandbox', ['vera_sandbox_create']],
] as const;

const knownNames = new Set<string>(groups.flatMap(([, names]) => [...names]));

export function withoutVeraCapabilityHints(description: string): string {
  return description.split(marker, 1)[0];
}

type NativePageQuery = {
  area: 'native';
  serverSlug: typeof nativeSlug;
  limit: number;
  offset: number;
};
type NativePageReader = (
  query: NativePageQuery,
  signal: AbortSignal,
) => Promise<{ output: string; isError: boolean }>;

/** Optional read-only preflight through the same route that serves manual
 * discovery. No cached account data, tool calls, raw descriptions or schemas. */
export async function readVeraCapabilityHints(
  read: NativePageReader,
  signal: AbortSignal,
  budgetMs = 900,
): Promise<string> {
  try {
    return await readWithDeadline(
      async (deadline) => {
        const names = new Set<string>();
        let offset = 0;
        for (let page = 0; page < 6; page++) {
          const result = await read(
            { area: 'native', serverSlug: nativeSlug, limit: 50, offset },
            deadline,
          );
          deadline.throwIfAborted();
          if (result.isError || result.output.length > 2_000_000) return '';
          const data = JSON.parse(result.output);
          if (!Array.isArray(data?.tools)) return '';
          // Managed discovery identifies the entire native page; direct discovery
          // identifies each row. An entry from another catalog never qualifies.
          for (const tool of data.tools) {
            if ((tool?.serverSlug ?? data.serverSlug) !== nativeSlug) continue;
            const exact = tool.toolName ?? tool.name;
            if (typeof exact !== 'string') continue;
            const name = exact.replace(/^vera_native__/, '');
            if (knownNames.has(name)) names.add(name);
          }
          if (data.nextOffset == null) break;
          if (!Number.isSafeInteger(data.nextOffset) || data.nextOffset <= offset) return '';
          offset = data.nextOffset;
        }
        const rows: string[] = [];
        let remaining = maxHintChars - marker.length - footer.length - 1;
        for (const [label, hints] of groups) {
          const prefix = `- ${label}: `;
          let row = prefix;
          for (const name of hints) {
            if (!names.has(name)) continue;
            const next = row + (row === prefix ? '' : ', ') + name;
            if (next.length + 1 > remaining) break;
            row = next;
          }
          if (row === prefix) continue;
          rows.push(row);
          remaining -= row.length + 1;
        }
        return rows.length ? `${marker}\n${rows.join('\n')}\n${footer}` : '';
      },
      signal,
      budgetMs,
      'SDK_VERA_HINTS_TIMEOUT',
    );
  } catch {
    // Do not retry on another route or prevent a turn from starting.
    signal.throwIfAborted();
    return '';
  }
}
