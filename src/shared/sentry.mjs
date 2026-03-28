import * as Sentry from '@sentry/node';
import { config } from './config.mjs';

let _initialized = false;

/**
 * Initialize Sentry for the given service.
 * Call once at process startup, before any other code runs.
 */
export function initSentry(serviceName) {
  if (_initialized || !config.sentryDsn) return;

  Sentry.init({
    dsn: config.sentryDsn,
    environment: config.sentryEnvironment,
    serverName: serviceName,
    tracesSampleRate: 1.0,
    profilesSampleRate: 0.1,
    integrations: [
      Sentry.httpIntegration(),
    ],
  });

  _initialized = true;
  console.log(`[RenderBase] Sentry initialized for ${serviceName}`);
}

export { Sentry };
