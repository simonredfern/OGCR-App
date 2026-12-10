import { env } from '$env/dynamic/public';
import { telemetryResponse } from '$lib/server/monitoring';
import { SessionOAuthHelper } from '$lib/oauth/sessionHelper';
import type { RequestHandler } from './$types';

// This app's Telemetry for a monitor such as Senti, guarded by CanGetTelemetry.
export const GET: RequestHandler = ({ request, url, locals }) =>
	telemetryResponse(
		request,
		url,
		env.PUBLIC_OBP_BASE_URL,
		__GIT_COMMIT__,
		SessionOAuthHelper.getSessionOAuth(locals.session)?.accessToken
	);
