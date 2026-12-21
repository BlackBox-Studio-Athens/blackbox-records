import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { environmentOf, OpsError, validSearchQuery, variantIdPattern, type OperatorEnvironment } from './arguments';

const staffOrigins = {
  uat: 'https://staff-uat.blackboxrecordsathens.com',
  prd: 'https://staff.blackboxrecordsathens.com',
} as const;
const identityPath = '/api/internal/variants';
const tokenIdentity = z.object({ email: z.email() });

export function staffOrigin(env: OperatorEnvironment) {
  return staffOrigins[environmentOf(env)];
}

type Cloudflared = (args: string[], timeout: number) => Promise<string>;
const exec = promisify(execFile);
const runCloudflared: Cloudflared = async (args, timeout) => {
  const { stdout } = await exec('cloudflared', args, { timeout, windowsHide: true, maxBuffer: 64 * 1024 });
  return stdout;
};

type AccessDependencies = {
  cloudflared?: Cloudflared;
  fetcher?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
};

type RequestOptions = {
  body?: object;
  idempotencyKey?: string;
  method?: 'PUT' | 'PATCH';
  retry?: false;
  searchParams?: URLSearchParams;
};

class UnconfirmedRequest extends OpsError {}

export class StaffHttpError extends OpsError {
  constructor(
    readonly status: number,
    detail = '',
  ) {
    super(
      (status === 409
        ? 'Staff returned HTTP 409. Reload the current state before trying again.'
        : `Staff returned HTTP ${status}.`) + (detail ? ` ${detail}` : ''),
    );
  }
}

// Reports Staff's own validation reason for a rejected write, as the Staff editor does. Printable text only, bounded.
export function problemDetail(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const record = body as Record<string, unknown>;
  const nested = record.error && typeof record.error === 'object' ? (record.error as Record<string, unknown>) : {};
  // As in Staff's extractSafeProblemDetail: trust `detail` only from the project's own /problems/ types.
  const localType = typeof record.type === 'string' && /^\/problems\/[a-z][a-z0-9_]*$/.test(record.type);
  if (!localType && 'type' in record) return '';
  const text = [...new Set([record.detail, record.error, nested.message])].filter(
    (value): value is string => typeof value === 'string' && !!value.trim(),
  );
  const fieldErrors = [record.fieldErrors, nested.details, nested.fieldErrors].find(
    (value): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value),
  );
  const fields = fieldErrors
    ? Object.entries(fieldErrors)
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
        .map(([field, message]) => `${field}: ${message}`)
    : [];
  return [...text, ...fields]
    .filter(Boolean)
    .join('; ')
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
    .slice(0, 500);
}

const limit = (maximum: number) =>
  z
    .string()
    .regex(/^[1-9]\d{0,2}$/)
    .refine((value) => Number(value) <= maximum);
const inventoryQuery = z.strictObject({ q: z.string().refine(validSearchQuery), limit: limit(50).optional() });
const stockHistoryQuery = z.strictObject({ limit: limit(100) });
const showWorkspaceQuery = z.strictObject({
  collection: z.literal('shows'),
  limit: limit(50),
  cursor: z
    .string()
    .min(1)
    .max(2048)
    .regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u)
    .optional(),
});

function staffUrl(origin: string, path: string, { body, method, searchParams, idempotencyKey }: RequestOptions) {
  const url = new URL(path, origin);
  if (
    !/^\/(?:api\/internal|_emdash\/api)\/[A-Za-z0-9_/-]+$/.test(path) ||
    path !== url.pathname ||
    url.protocol !== 'https:' ||
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (method && (!['PUT', 'PATCH'].includes(method) || body === undefined)) ||
    (idempotencyKey !== undefined && (body === undefined || !z.uuidv4().safeParse(idempotencyKey).success))
  ) {
    throw new OpsError('Request must use the selected HTTPS Staff API.');
  }
  if (!searchParams) return url;

  const segments = path.split('/');
  const querySchema =
    path === '/api/internal/inventory'
      ? inventoryQuery
      : path === identityPath
        ? z.strictObject({ limit: z.literal('1') })
        : path === '/_emdash/api/blackbox/workspace'
          ? showWorkspaceQuery
          : segments.length === 7 &&
              segments[3] === 'variants' &&
              variantIdPattern.test(segments[4]!) &&
              segments[5] === 'stock' &&
              segments[6] === 'history' &&
              path.startsWith('/api/internal/')
            ? stockHistoryQuery
            : undefined;
  const query = Object.fromEntries(searchParams);
  if (
    body !== undefined ||
    method ||
    searchParams.size !== Object.keys(query).length ||
    !querySchema?.safeParse(query).success
  ) {
    throw new OpsError('Query parameters are restricted to allowlisted Staff GET requests.');
  }
  url.search = new URLSearchParams(query).toString();
  return url;
}

export function createStaffClient(
  env: OperatorEnvironment,
  { cloudflared = runCloudflared, fetcher = fetch, wait = delay }: AccessDependencies = {},
) {
  const origin = staffOrigin(env);
  const loginHint = `Run pnpm ops login ${env}.`;

  // One invocation reads the cloudflared token once and keeps it in memory only; starting cloudflared per request is
  // slow on Windows and intermittently exceeds its timeout between the steps of one write.
  let cachedToken: Promise<string> | undefined;
  async function readAccessToken(): Promise<string> {
    const token = await cloudflared(['access', 'token', `-app=${origin}`], 20_000)
      .then((stdout) => stdout.trim())
      .catch(() => '');
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
      throw new OpsError(`Access token unavailable. ${loginHint}`);
    }
    return token;
  }
  function accessToken(): Promise<string> {
    cachedToken ??= readAccessToken().catch((error: unknown) => {
      cachedToken = undefined;
      throw error;
    });
    return cachedToken;
  }

  async function requestOnce(
    url: URL,
    token: string,
    body?: BodyInit,
    idempotencyKey?: string,
    method = body === undefined ? 'GET' : 'POST',
  ): Promise<unknown> {
    const headers = new Headers({
      accept: 'application/json',
      'cf-access-token': token,
    });
    if (url.pathname.startsWith('/_emdash/api/')) headers.set('X-EmDash-Request', '1');
    if (body !== undefined) {
      headers.set('Origin', origin);
      if (url.pathname.startsWith('/api/internal/')) headers.set('X-Blackbox-Request', '1');
      if (typeof body === 'string') headers.set('Content-Type', 'application/json');
    }
    if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);

    let response: Response;
    try {
      response = await fetcher(url, {
        method,
        ...(body === undefined ? {} : { body }),
        headers,
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new UnconfirmedRequest('Staff did not confirm the request.');
    }
    if (!response.ok || response.redirected || response.type === 'opaqueredirect') {
      if ([400, 409, 422].includes(response.status) && !response.redirected) {
        const text = await response.text().catch(() => '');
        let body: unknown;
        try {
          body = text.length <= 64 * 1024 ? JSON.parse(text) : null;
        } catch {
          body = null;
        }
        throw new StaffHttpError(response.status, problemDetail(body));
      }
      await response.body?.cancel().catch(() => undefined);
      if (
        response.redirected ||
        response.type === 'opaqueredirect' ||
        (response.status >= 300 && response.status < 400)
      ) {
        throw new OpsError(`Staff redirected the request. ${loginHint}`);
      }
      if (response.status === 401) throw new OpsError(`Staff could not verify Access. ${loginHint}`);
      const message = `Staff returned HTTP ${response.status}.`;
      if ([502, 503, 504].includes(response.status)) throw new UnconfirmedRequest(message);
      throw new StaffHttpError(response.status);
    }
    try {
      return await response.json();
    } catch {
      throw new UnconfirmedRequest('Staff did not return a readable result.');
    }
  }

  return {
    async login() {
      try {
        await cloudflared(['access', 'login', origin], 120_000);
      } catch {
        throw new OpsError(`Access login failed. Check cloudflared and sign in when your browser opens. ${loginHint}`);
      }
    },
    async whoami() {
      const token = await accessToken();
      // The internal read runs the Worker's JWT verifier without EmDash user provisioning.
      const url = staffUrl(origin, identityPath, { searchParams: new URLSearchParams({ limit: '1' }) });
      const result = await requestOnce(url, token);
      if (!Array.isArray(result)) throw new OpsError('Identity check returned an unexpected Staff response.');
      try {
        const payload = Buffer.from(token.split('.')[1], 'base64url').toString('utf8');
        return tokenIdentity.parse(JSON.parse(payload)).email;
      } catch {
        throw new OpsError('Verified Access token did not contain an operator email.');
      }
    },
    async request(path: string, options: RequestOptions = {}) {
      const url = staffUrl(origin, path, options);
      const { body, idempotencyKey, method, retry } = options;
      const payload = body === undefined || body instanceof FormData ? body : JSON.stringify(body);
      const attempt = async () => requestOnce(url, await accessToken(), payload, idempotencyKey, method);
      try {
        return await attempt();
      } catch (error) {
        if (payload === undefined || retry === false || method === 'PATCH' || !(error instanceof UnconfirmedRequest))
          throw error;
        await wait(1_000);
        return attempt();
      }
    },
  };
}

export type StaffClient = ReturnType<typeof createStaffClient>;
