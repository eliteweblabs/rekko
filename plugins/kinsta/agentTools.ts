/**
 * Kinsta™ WordPress hosting tools — list/create/delete sites, backups, cache, SSH.
 * Feature-gated: `kinsta`. Off unless the add-on is enabled on the install.
 */
import { hasFeature } from '../../src/lib/features';
import type { AgentToolDef, AgentToolModule, ToolContext } from '../../src/lib/agentTools/types';
import {
  formatKinstaSitesSummary,
  isKinstaConfigured,
  kinstaClearCache,
  kinstaCreateManualBackup,
  kinstaCreateSite,
  kinstaDeleteSite,
  kinstaGetOperation,
  kinstaGetSite,
  kinstaListBackups,
  kinstaListSites,
} from './kinstaClient';
import { sshModule } from './sshAgentTools';

const KINSTA_UNCONFIGURED = 'KINSTA_API_KEY and KINSTA_COMPANY_ID must be set on this service';

async function handle_list_kinsta_sites(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
  if (!isKinstaConfigured()) {
    return JSON.stringify({ error: KINSTA_UNCONFIGURED });
  }
  const siteId = typeof args.site_id === 'string' ? args.site_id.trim() : '';
  if (siteId) {
    const one = await kinstaGetSite(siteId);
    if (!one.ok) return JSON.stringify({ error: one.error });
    return JSON.stringify({
      ok: true,
      summary: formatKinstaSitesSummary([one.site]),
      sites: [one.site],
    });
  }
  const includeEnvironments = args.include_environments !== false;
  const result = await kinstaListSites({ includeEnvironments });
  if (!result.ok) return JSON.stringify({ error: result.error });
  return JSON.stringify({
    ok: true,
    company_id: result.company_id,
    summary: formatKinstaSitesSummary(result.sites),
    sites: result.sites,
  });
}

async function handle_clear_kinsta_cache(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
  if (!isKinstaConfigured()) {
    return JSON.stringify({ error: KINSTA_UNCONFIGURED });
  }
  const environmentId = String(args.environment_id ?? '').trim();
  const result = await kinstaClearCache(environmentId);
  if (!result.ok) return JSON.stringify({ error: result.error });
  return JSON.stringify({
    ok: true,
    operation_id: result.operation_id,
    dry_run: result.dry_run ?? false,
    hint: 'Poll get_kinsta_operation until status is has_completed or has_failed.',
  });
}

async function handle_get_kinsta_operation(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
  if (!isKinstaConfigured()) {
    return JSON.stringify({ error: KINSTA_UNCONFIGURED });
  }
  const operationId = String(args.operation_id ?? '').trim();
  const result = await kinstaGetOperation(operationId);
  if (!result.ok) return JSON.stringify({ error: result.error });
  return JSON.stringify({ ok: true, status: result.status, data: result.data });
}

async function handle_create_kinsta_site(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
  if (!isKinstaConfigured()) {
    return JSON.stringify({ error: KINSTA_UNCONFIGURED });
  }
  const installMode =
    args.install_mode === 'clone' ? 'clone' : args.install_mode === 'new' ? 'new' : undefined;
  const result = await kinstaCreateSite({
    display_name: String(args.display_name ?? ''),
    region: typeof args.region === 'string' ? args.region : undefined,
    install_mode: installMode,
    source_env_id: typeof args.source_env_id === 'string' ? args.source_env_id : undefined,
    admin_email: typeof args.admin_email === 'string' ? args.admin_email : undefined,
    admin_user: typeof args.admin_user === 'string' ? args.admin_user : undefined,
    admin_password: typeof args.admin_password === 'string' ? args.admin_password : undefined,
    site_title: typeof args.site_title === 'string' ? args.site_title : undefined,
    woocommerce: args.woocommerce === true,
    wordpressseo: args.wordpressseo === true,
  });
  if (!result.ok) return JSON.stringify({ error: result.error });
  return JSON.stringify({
    ok: true,
    operation_id: result.operation_id,
    dry_run: result.dry_run ?? false,
    hint: 'Poll get_kinsta_operation until has_completed (site create can take 1–3 minutes).',
  });
}

async function handle_delete_kinsta_site(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
  if (!isKinstaConfigured()) {
    return JSON.stringify({ error: KINSTA_UNCONFIGURED });
  }
  const siteId = String(args.site_id ?? '').trim();
  if (!siteId) return JSON.stringify({ error: 'site_id is required' });

  const confirmed = args.confirmed === true;
  if (!confirmed) {
    const site = await kinstaGetSite(siteId);
    if (!site.ok) return JSON.stringify({ error: site.error });
    return JSON.stringify({
      blocked: true,
      reason: 'confirmation_required',
      site_id: siteId,
      site: site.site,
      summary: formatKinstaSitesSummary([site.site]),
      warning: `Permanently delete Kinsta site "${site.site.display_name || site.site.name}" (${siteId})? This cannot be undone.`,
      hint: 'Warn the user, then re-call delete_kinsta_site with the same site_id and confirmed:true.',
    });
  }

  const result = await kinstaDeleteSite(siteId);
  if (!result.ok) return JSON.stringify({ error: result.error });
  return JSON.stringify({
    ok: true,
    operation_id: result.operation_id,
    dry_run: result.dry_run ?? false,
    site_id: siteId,
    hint: 'Poll get_kinsta_operation until has_completed.',
  });
}

async function handle_backup_kinsta_site(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
  if (!isKinstaConfigured()) {
    return JSON.stringify({ error: KINSTA_UNCONFIGURED });
  }
  const environmentId = String(args.environment_id ?? '').trim();
  const tag = typeof args.tag === 'string' ? args.tag : undefined;
  const result = await kinstaCreateManualBackup(environmentId, tag);
  if (!result.ok) return JSON.stringify({ error: result.error });
  return JSON.stringify({
    ok: true,
    operation_id: result.operation_id,
    dry_run: result.dry_run ?? false,
    hint: 'Poll get_kinsta_operation until has_completed, then list_kinsta_backups to verify.',
  });
}

async function handle_list_kinsta_backups(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
  if (!isKinstaConfigured()) {
    return JSON.stringify({ error: KINSTA_UNCONFIGURED });
  }
  const environmentId = String(args.environment_id ?? '').trim();
  const result = await kinstaListBackups(environmentId);
  if (!result.ok) return JSON.stringify({ error: result.error });
  return JSON.stringify({
    ok: true,
    environment_id: result.environment_id,
    backup_count: result.backups.length,
    backups: result.backups,
  });
}

const kinstaDefinitions: AgentToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'list_kinsta_sites',
      description:
        'List WordPress sites on Kinsta for the configured company (KINSTA_API_KEY + KINSTA_COMPANY_ID). Returns site ids, statuses, and optionally live/staging environment ids, primary domains, and PHP versions. Use for Kinsta hosting questions, finding environment_id before cache clears, or client site inventory.',
      parameters: {
        type: 'object',
        properties: {
          include_environments: {
            type: 'boolean',
            description: 'Include live/staging environment details (default true)',
          },
          site_id: {
            type: 'string',
            description: 'Optional: fetch one site by id instead of listing all',
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clear_kinsta_cache',
      description:
        'Clear Kinsta site cache for a specific environment_id (from list_kinsta_sites). Returns operation_id — poll with get_kinsta_operation. Requires KINSTA_API_KEY.',
      parameters: {
        type: 'object',
        properties: {
          environment_id: {
            type: 'string',
            description: 'Kinsta environment UUID (live or staging)',
          },
        },
        required: ['environment_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_kinsta_operation',
      description:
        'Check status of an async Kinsta API operation (site create, cache clear, backup, etc.). Status values include has_completed and has_failed.',
      parameters: {
        type: 'object',
        properties: {
          operation_id: { type: 'string', description: 'operation_id from a prior Kinsta tool call' },
        },
        required: ['operation_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_kinsta_site',
      description:
        'Create a new Kinsta WordPress site (fresh install or clone from an existing environment). Returns operation_id — poll with get_kinsta_operation (provisioning often takes 1–3 minutes). Requires KINSTA_API_KEY + KINSTA_COMPANY_ID.',
      parameters: {
        type: 'object',
        properties: {
          display_name: { type: 'string', description: 'Site label in MyKinsta (e.g. client name)' },
          region: {
            type: 'string',
            description: 'GCP region for new installs (default us-central1). Examples: us-east1, europe-west1.',
          },
          install_mode: {
            type: 'string',
            enum: ['new', 'clone'],
            description: 'new = fresh WordPress; clone = copy from source_env_id',
          },
          source_env_id: {
            type: 'string',
            description: 'Required when install_mode is clone — environment to copy from',
          },
          admin_email: {
            type: 'string',
            description: 'WP admin email (required for install_mode new)',
          },
          admin_user: {
            type: 'string',
            description: 'WP admin username (required for install_mode new)',
          },
          admin_password: {
            type: 'string',
            description: 'WP admin password (required for install_mode new)',
          },
          site_title: {
            type: 'string',
            description: 'WordPress site title (defaults to display_name)',
          },
          woocommerce: {
            type: 'boolean',
            description: 'Pre-install WooCommerce (default false)',
          },
          wordpressseo: {
            type: 'boolean',
            description: 'Pre-install Yoast SEO (default false)',
          },
        },
        required: ['display_name'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_kinsta_site',
      description:
        'Permanently delete a Kinsta WordPress site by site_id. Destructive and irreversible — warn the user and require confirmed:true before calling.',
      parameters: {
        type: 'object',
        properties: {
          site_id: { type: 'string', description: 'Kinsta site UUID from list_kinsta_sites' },
          confirmed: {
            type: 'boolean',
            description: 'Must be true after the user explicitly confirms deletion',
          },
        },
        required: ['site_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'backup_kinsta_site',
      description:
        'Create a manual backup for a Kinsta environment. Returns operation_id — poll with get_kinsta_operation. Use list_kinsta_backups to see existing backups first.',
      parameters: {
        type: 'object',
        properties: {
          environment_id: {
            type: 'string',
            description: 'Kinsta environment UUID (live or staging) from list_kinsta_sites',
          },
          tag: { type: 'string', description: 'Optional short label to identify this backup later' },
        },
        required: ['environment_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_kinsta_backups',
      description:
        'List manual, scheduled, and system backups for a Kinsta environment. Use before restore or to verify a backup_kinsta_site completed.',
      parameters: {
        type: 'object',
        properties: {
          environment_id: {
            type: 'string',
            description: 'Kinsta environment UUID from list_kinsta_sites',
          },
        },
        required: ['environment_id'],
        additionalProperties: false,
      },
    },
  },
];

export const kinstaModule: AgentToolModule = {
  id: 'kinsta',
  enabled: () => hasFeature('kinsta'),
  definitions(ctx: ToolContext): AgentToolDef[] {
    const defs = [...kinstaDefinitions];
    if (sshModule.enabled(ctx)) {
      defs.push(...sshModule.definitions(ctx));
    }
    return defs;
  },
  handlers: {
    list_kinsta_sites: handle_list_kinsta_sites,
    clear_kinsta_cache: handle_clear_kinsta_cache,
    get_kinsta_operation: handle_get_kinsta_operation,
    create_kinsta_site: handle_create_kinsta_site,
    delete_kinsta_site: handle_delete_kinsta_site,
    backup_kinsta_site: handle_backup_kinsta_site,
    list_kinsta_backups: handle_list_kinsta_backups,
    ...sshModule.handlers,
  },
};
