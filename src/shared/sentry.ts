import * as Sentry from '@sentry/node';
import { config } from './config.js';

let _initialized = false;

export function initSentry(serviceName: string): void {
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
