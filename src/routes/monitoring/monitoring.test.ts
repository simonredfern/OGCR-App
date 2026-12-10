import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const publicEnv = vi.hoisted(() => ({ PUBLIC_OBP_BASE_URL: 'http://obp' as string | undefined }));
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }));
// The session stands in as { accessToken } so a test can log a User in.
vi.mock('$lib/oauth/sessionHelper', () => ({ SessionOAuthHelper: { getSessionOAuth: (session: any) => session } }));

import { GET as logCacheGET } from './log-cache/[level]/+server';
import { GET as telemetryGET } from './telemetry/+server';
import { LOG_LEVELS, clearLogCache, clearRoleCheckCache, record } from '$lib/server/monitoring';

// The OGCR App's /monitoring routes, guarded by the same OBP Roles as OBP-API's own log cache and Telemetry.
// The code under $lib/server/monitoring is a copy of OBP-Frontend's packages/shared/src/lib/server/monitoring.

describe('monitoring endpoints', () => {
	// A fake OBP-API: what each token may do, as GET /banks/SYS/my/roles/ROLE answers it.
	const tokens: Record<string, Record<string, boolean>> = {
		'all-reader': { CanGetSystemLogCacheAll: true },
		'error-reader': { CanGetSystemLogCacheError: true },
		'info-reader': { CanGetSystemLogCacheInfo: true },
		'telemetry-reader': { CanGetTelemetry: true },
		'not-allowed': { CanGetSystemLogCacheAll: false, CanGetTelemetry: false },
		'no-roles': {}
	};
	const fakeObpApi = vi.fn(async (url: string, init: any) => {
		const token = init.headers.Authorization.slice('Bearer '.length);
		if (!url.startsWith('http://obp/obp/v7.0.0/banks/SYS/my/roles/')) return new Response('{}', { status: 404 });
		if (!(token in tokens)) return new Response('{}', { status: 401 });
		const role = decodeURIComponent(url.split('/').pop()!);
		return new Response(JSON.stringify({ allowed: tokens[token][role] ?? false }), { status: 200 });
	});

	const call = async (
		handler: any,
		path: string,
		token?: string,
		params: Record<string, string> = {},
		sessionToken?: string
	) => {
		const url = new URL(`http://localhost${path}`);
		const request = new Request(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
		const locals = { session: sessionToken ? { accessToken: sessionToken } : undefined };
		const response: Response = await handler({ request, url, params, locals });
		return { status: response.status, body: await response.json() };
	};
	const getLogs = (level: string, token?: string, query = '') =>
		call(logCacheGET, `/monitoring/log-cache/${level}${query}`, token, { level });
	const getTelemetry = (token?: string, query = '') => call(telemetryGET, `/monitoring/telemetry${query}`, token);

	beforeEach(() => {
		clearRoleCheckCache();
		clearLogCache();
		fakeObpApi.mockClear();
		vi.stubGlobal('fetch', fakeObpApi);
		publicEnv.PUBLIC_OBP_BASE_URL = 'http://obp';
		for (const level of LOG_LEVELS) record(level, `a ${level} line`);
	});
	afterEach(() => vi.unstubAllGlobals());

	const capitalised = (level: string) => level.charAt(0).toUpperCase() + level.slice(1);

	it.each(LOG_LEVELS)('refuses the %s log cache to tokens without its Roles, returning no lines', async (level) => {
		const otherLevel = level === 'error' ? 'info-reader' : 'error-reader';
		for (const token of ['no-roles', 'telemetry-reader', 'not-allowed', otherLevel]) {
			const res = await getLogs(level, token);
			expect(res.status).toBe(403);
			expect(res.body.entries).toBeUndefined();
		}
	});

	it('returns every level only with CanGetSystemLogCacheAll, not with a single level Role', async () => {
		const all = await getLogs('all', 'all-reader');
		expect(all.status).toBe(200);
		expect(all.body.entries).toHaveLength(5);
		const refused = await getLogs('all', 'error-reader');
		expect(refused.status).toBe(403);
		expect(refused.body.entries).toBeUndefined();
		expect(fakeObpApi.mock.calls.map((c) => c[0].split('/').pop())).toEqual([
			'CanGetSystemLogCacheAll',
			'CanGetSystemLogCacheAll'
		]);
	});

	it('answers 404 for an unknown level without asking OBP-API', async () => {
		const res = await getLogs('secrets', 'all-reader');
		expect(res.status).toBe(404);
		expect(fakeObpApi).not.toHaveBeenCalled();
	});

	it('returns Telemetry only with CanGetTelemetry', async () => {
		const ok = await getTelemetry('telemetry-reader');
		expect(ok.status).toBe(200);
		expect(ok.body.meters.length).toBeGreaterThan(0);
		for (const token of ['all-reader', 'not-allowed', 'no-roles']) {
			const res = await getTelemetry(token);
			expect(res.status).toBe(403);
			expect(res.body.meters).toBeUndefined();
		}
	});

	it('refuses without a token, or with one OBP-API does not accept, without returning data', async () => {
		for (const res of [await getLogs('error'), await getLogs('error', 'unknown-token'), await getTelemetry(), await getTelemetry('unknown-token')]) {
			expect(res.status).toBe(401);
			expect(res.body.entries).toBeUndefined();
			expect(res.body.meters).toBeUndefined();
		}
	});

	it("uses the logged-in User's session token when there is no Bearer header, with the same Roles", async () => {
		const ok = await call(logCacheGET, '/monitoring/log-cache/all', undefined, { level: 'all' }, 'all-reader');
		expect(ok.status).toBe(200);
		expect(ok.body.entries).toHaveLength(5);
		const refused = await call(telemetryGET, '/monitoring/telemetry', undefined, {}, 'all-reader');
		expect(refused.status).toBe(403);
		expect(refused.body.meters).toBeUndefined();
		const expired = await call(logCacheGET, '/monitoring/log-cache/error', undefined, { level: 'error' }, 'unknown-token');
		expect(expired.status).toBe(401);
		expect(expired.body.entries).toBeUndefined();
	});
});
