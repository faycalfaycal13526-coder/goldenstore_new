/* =========================================================================
   Resource-usage tracking — D1 counters + optional Cloudflare GraphQL API.
   Kept independent of lib/push.ts / lib/firebase.ts to avoid import cycles.
   ========================================================================= */
import type { Env } from './env.js';
import { nowSec } from './utils.js';

const USAGE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS firebase_usage (
     day TEXT PRIMARY KEY,
     reads INTEGER NOT NULL DEFAULT 0,
     writes INTEGER NOT NULL DEFAULT 0,
     updated_at INTEGER NOT NULL
   )`,
];
// Module-level flag — env.DB is a fresh proxy per access, so a WeakSet on it
// never hits and the CREATE TABLE re-ran on every counted Firebase call.
let usageSchemaReady = false;

export async function ensureUsageSchema(env: Env): Promise<void> {
  const db: any = env.DB;
  if (usageSchemaReady) return;
  for (const sql of USAGE_SCHEMA) await db.prepare(sql).run();
  usageSchemaReady = true;
}

/** Fire-and-forget-friendly counter. Never throws into the caller. */
export async function recordFirebaseUsage(env: Env, kind: 'reads' | 'writes', count = 1): Promise<void> {
  try {
    await ensureUsageSchema(env);
    const day = new Date().toISOString().slice(0, 10);
    const column = kind === 'reads' ? 'reads' : 'writes';
    await env.DB.prepare(`INSERT INTO firebase_usage (day, reads, writes, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(day) DO UPDATE SET ${column} = ${column} + excluded.${column},
          updated_at = excluded.updated_at`)
      .bind(day, kind === 'reads' ? count : 0, kind === 'writes' ? count : 0, nowSec()).run();
  } catch (error: any) {
    console.warn('[usage] firebase counter failed:', error?.message || error);
  }
}

export async function firebaseUsage(env: Env, days = 7): Promise<any[]> {
  await ensureUsageSchema(env);
  const limit = Math.max(1, Math.min(days, 31));
  const rows: any = await env.DB.prepare(
    'SELECT day, reads, writes FROM firebase_usage ORDER BY day DESC LIMIT ?',
  ).bind(limit).all().catch(() => ({ results: [] }));
  const byDay = new Map<string, any>();
  for (const r of (rows.results || []) as any[]) byDay.set(String(r.day), r);
  // ALWAYS return `days` rows so the dashboard explicitly shows 0 instead of
  // an empty section on a quiet day (and right after deployment).
  const out: any[] = [];
  const today = new Date();
  for (let i = 0; i < limit; i++) {
    const day = new Date(today.getTime() - i * 86400 * 1000).toISOString().slice(0, 10);
    const r = byDay.get(day);
    out.push({ day, reads: Number(r?.reads || 0), writes: Number(r?.writes || 0) });
  }
  return out;
}

/* -------------------------------------------------------------------
   Cloudflare GraphQL Analytics API
   -------------------------------------------------------------------
   Cloudflare's daily HTTP dataset uses `date_geq` + `date_lt` (NOT
   `date_leq`), String variables and lives either under viewer.accounts or
   viewer.zones depending on the API token scope. A zone-scoped token returns
   an EMPTY accounts array, which used to be silently reported as zero usage.
   ------------------------------------------------------------------- */
const CF_GRAPHQL_ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';
const CF_METRICS = `dimensions { date }
          sum { requests bytes cachedRequests cachedBytes pageViews threats }`;

const CF_ACCOUNT_QUERY = `query GsUsage($tag: String!, $since: String!, $until: String!) {
  viewer {
    accounts(filter: { accountTag: $tag }) {
      httpRequests1dGroups(limit: 31, filter: { date_geq: $since, date_lt: $until }, orderBy: [date_ASC]) {
        ${CF_METRICS}
      }
    }
  }
}`;
const CF_ZONE_QUERY = `query GsUsage($tag: String!, $since: String!, $until: String!) {
  viewer {
    zones(filter: { zoneTag: $tag }) {
      httpRequests1dGroups(limit: 31, filter: { date_geq: $since, date_lt: $until }, orderBy: [date_ASC]) {
        ${CF_METRICS}
      }
    }
  }
}`;

/* Zone-scoped tokens cannot see viewer.accounts, so they need a zoneTag.
   Resolve it automatically from the store domain instead of forcing the
   owner to configure a third secret. Cached per isolate for 10 minutes. */
const zoneCache = new Map<string, { tag: string; at: number }>();
async function discoverZoneTag(env: Env, token: string): Promise<string> {
  const domain = String(env.STORE_DOMAIN || '').trim().replace(/^www\./, '');
  if (!domain) return '';
  const key = `${domain}:${token.slice(-6)}`;
  const hit = zoneCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.tag;
  try {
    const url = `https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(domain)}&per_page=1`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload: any = await response.json().catch(() => ({}));
    const tag = String(payload?.result?.[0]?.id || '');
    if (response.ok && tag) {
      zoneCache.set(key, { tag, at: Date.now() });
      return tag;
    }
  } catch (error: any) {
    console.warn('[usage] zone lookup failed:', error?.message || error);
  }
  return '';
}

async function cfConfig(env: Env) {
  // Accept the common aliases so whichever name is used in the dashboard works.
  const token = String(env.CF_API_TOKEN || env.CLOUDFLARE_API_TOKEN || env.CF_ANALYTICS_TOKEN || '').trim();
  const accountTag = String(env.CF_ACCOUNT_ID || env.R2_ACCOUNT_ID || '').trim();
  let zoneTag = String(env.CF_ZONE_ID || '').trim();
  let zoneSource: string | null = zoneTag ? 'CF_ZONE_ID' : null;
  if (!zoneTag && token) {
    const found = await discoverZoneTag(env, token);
    if (found) { zoneTag = found; zoneSource = 'auto_discovery'; }
  }
  return { token, accountTag, zoneTag, config: {
    endpoint: CF_GRAPHQL_ENDPOINT,
    has_token: !!token,
    token_source: env.CF_API_TOKEN ? 'CF_API_TOKEN'
      : env.CLOUDFLARE_API_TOKEN ? 'CLOUDFLARE_API_TOKEN'
        : env.CF_ANALYTICS_TOKEN ? 'CF_ANALYTICS_TOKEN' : null,
    token_tail: token ? token.slice(-4) : '',   // never expose the secret
    has_account: !!accountTag,
    account_source: env.CF_ACCOUNT_ID ? 'CF_ACCOUNT_ID' : (env.R2_ACCOUNT_ID ? 'R2_ACCOUNT_ID' : null),
    has_zone: !!zoneTag,
    zone_source: zoneSource,
  } };
}

async function cfRequest(token: string, query: string, variables: Record<string, string>) {
  const response = await fetch(CF_GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const text = await response.text();
  let payload: any = {};
  try { payload = JSON.parse(text); } catch { /* non-JSON error page */ }
  return { status: response.status, ok: response.ok, payload, raw: text.slice(0, 600) };
}

/** Returns explicit zeros + a precise reason when it cannot fetch data. */
export async function cloudflareUsage(env: Env, opts: { debug?: boolean; days?: number } = {}): Promise<any> {
  // Selectable range for the Command Center (7 / 14 / 30 days). Cloudflare's
  // 1d dataset allows at most 31 groups per query.
  const days = Math.max(1, Math.min(Number(opts.days) || 7, 30));
  const { token, accountTag, zoneTag, config } = await cfConfig(env);
  const empty = { configured: false, requests: 0, bytes: 0, cached_requests: 0,
    cached_bytes: 0, page_views: 0, threats: 0, series: [], source: null as string | null,
    config, attempts: [] as any[], days };
  if (!token || (!accountTag && !zoneTag)) {
    return { ...empty, error: 'missing_configuration',
      hint: 'Run `npx wrangler secret put CF_API_TOKEN` on the goldenstore-api Worker, plus CF_ACCOUNT_ID (or CF_ZONE_ID for a zone-scoped token). Secrets belong on the Worker, not only the Pages project.' };
  }

  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const since = iso(new Date(now.getTime() - days * 86400 * 1000));
  const until = iso(new Date(now.getTime() + 86400 * 1000)); // exclusive date_lt
  const attempts: any[] = [];
  let groups: any[] = [], source: string | null = null, lastError = '';

  const trySource = async (name: 'accounts' | 'zones', tag: string, query: string) => {
    try {
      const r = await cfRequest(token, query, { tag, since, until });
      const errors = Array.isArray(r.payload?.errors)
        ? r.payload.errors.map((e: any) => String(e?.message || e)) : [];
      const nodes = r.payload?.data?.viewer?.[name];
      attempts.push({
        source: name, status: r.status, errors,
        nodes: Array.isArray(nodes) ? nodes.length : null,
        ...(opts.debug ? { raw: r.raw } : {}),
      });
      if (!r.ok) { lastError = `HTTP ${r.status}: ${errors[0] || r.raw.slice(0, 160)}`; return; }
      if (errors.length) { lastError = errors[0]; return; }
      if (Array.isArray(nodes) && nodes.length) {
        groups = nodes[0]?.httpRequests1dGroups || [];
        source = name;
      } else if (!lastError) {
        lastError = 'no_visible_account_or_zone';
      }
    } catch (error: any) {
      attempts.push({ source: name, status: 0, errors: [String(error?.message || error)] });
      lastError = String(error?.message || error);
    }
  };

  if (accountTag) await trySource('accounts', accountTag, CF_ACCOUNT_QUERY);
  if (!source && zoneTag) await trySource('zones', zoneTag, CF_ZONE_QUERY);

  if (!source) {
    return { ...empty, configured: true, attempts,
      error: lastError || 'no_data',
      hint: 'The token cannot see any account/zone analytics. Create a token with "Account → Analytics: Read" (or "Zone → Analytics: Read" + CF_ZONE_ID), then set it with: npx wrangler secret put CF_API_TOKEN.' };
  }

  const series = (groups || []).map((g: any) => ({
    date: String(g?.dimensions?.date || '').slice(0, 10),
    requests: Number(g?.sum?.requests || 0),
    bytes: Number(g?.sum?.bytes || 0),
    cachedRequests: Number(g?.sum?.cachedRequests || 0),
    cachedBytes: Number(g?.sum?.cachedBytes || 0),
    pageViews: Number(g?.sum?.pageViews || 0),
    threats: Number(g?.sum?.threats || 0),
  }));
  const sum = (key: string) => series.reduce((a: number, b: any) => a + Number(b[key] || 0), 0);
  return {
    configured: true, source, days, from: since, until_exclusive: until,
    requests: sum('requests'), bytes: sum('bytes'),
    cached_requests: sum('cachedRequests'), cached_bytes: sum('cachedBytes'),
    page_views: sum('pageViews'), threats: sum('threats'),
    series, config, ...(opts.debug ? { attempts } : { attempts: [] }),
  };
}

/* ── D1 daily quota monitor ──────────────────────────────────────────────
   The free plan counts every row a D1 query touches (rows_read) against a
   5,000,000/day limit that resets at 00:00 UTC; at 100% EVERY D1 query in
   the store starts failing. Cloudflare offers no native D1 quota alert on
   this plan, so the worker cron polls this counter and the alert logic in
   the scheduled handler warns at 50% and 80%. */
export const D1_DAILY_LIMIT = 5_000_000;

const D1_QUOTA_QUERY = `query GsD1Quota($tag: String!, $from: Time!, $to: Time!) {
  viewer {
    accounts(filter: { accountTag: $tag }) {
      d1QueriesAdaptiveGroups(limit: 1,
        filter: { datetime_geq: $from, datetime_lt: $to }) {
        sum { rowsRead rowsWritten }
        count
      }
    }
  }
}`;

/** rows_read + rows_written consumed today (UTC) for the bound D1 database. */
export async function d1QuotaUsage(env: Env): Promise<any> {
  const empty = { configured: false, rows_read_today: 0, rows_written_today: 0,
    queries_today: 0, limit: D1_DAILY_LIMIT, percent: 0, source: null as string | null,
    error: null as string | null };
  const { token, accountTag } = await cfConfig(env);
  if (!token || !accountTag) {
    return { ...empty, error: 'missing_configuration',
      hint: 'Set CF_API_TOKEN + CF_ACCOUNT_ID worker secrets to enable D1 quota monitoring.' };
  }
  const from = new Date();
  from.setUTCHours(0, 0, 0, 0);
  const to = new Date();
  to.setUTCMinutes(to.getUTCMinutes() + 1);
  try {
    const r = await cfRequest(token, D1_QUOTA_QUERY, {
      tag: accountTag, from: from.toISOString(), to: to.toISOString(),
    });
    const errors = Array.isArray(r.payload?.errors)
      ? r.payload.errors.map((e: any) => String(e?.message || e)) : [];
    const node = r.payload?.data?.viewer?.accounts?.[0]?.d1QueriesAdaptiveGroups?.[0];
    if (!r.ok || errors.length || !node) {
      return { ...empty, configured: true, error: errors[0] || `HTTP ${r.status}` };
    }
    const rowsRead = Number(node?.sum?.rowsRead || 0);
    return { ...empty, configured: true, source: 'd1QueriesAdaptiveGroups',
      rows_read_today: rowsRead,
      rows_written_today: Number(node?.sum?.rowsWritten || 0),
      queries_today: Number(node?.count || 0),
      percent: Math.round((rowsRead / D1_DAILY_LIMIT) * 1000) / 10 };
  } catch (error: any) {
    return { ...empty, configured: true, error: String(error?.message || error) };
  }
}
