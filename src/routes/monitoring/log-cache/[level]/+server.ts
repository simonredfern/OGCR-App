import { env } from '$env/dynamic/public';
import { logCacheResponse } from '$lib/server/monitoring';
import { SessionOAuthHelper } from '$lib/oauth/sessionHelper';
import type { RequestHandler } from './$types';

// This app's log cache for a monitor such as Senti, guarded by OBP-API's log cache Roles.
export const GET: RequestHandler = ({ params, request, url, locals }) =>
	logCacheResponse(
		params.level,
		request,
		url,
		env.PUBLIC_OBP_BASE_URL,
		SessionOAuthHelper.getSessionOAuth(locals.session)?.accessToken
	);
