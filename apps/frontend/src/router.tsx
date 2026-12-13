import { createRouter } from '@tanstack/react-router';
import { rootRoute } from './routes/__root';
import { loginRoute } from './routes/login';
import { signupRoute } from './routes/signup';

import { indexRoute } from './routes/index';
import { whatsappSetupRoute } from './routes/whatsapp-setup';
import { messagesRoute } from './routes/messages';
import { detectionsRoute } from './routes/messages/detections';
import { analyticsRoute } from './routes/analytics';
import { settingsRoute } from './routes/settings';
import { privacyMonitorRoute } from './routes/privacy-monitor';
import { addAccountRoute } from './routes/accounts/add';
import { manageAccountsRoute } from './routes/accounts/manage';
import { chatInsightsRoute } from './routes/chat-insights';
import { behavioralAlertsRoute } from './routes/behavioral-alerts';

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  signupRoute,
  whatsappSetupRoute,
  messagesRoute,
  detectionsRoute,
  analyticsRoute,
  settingsRoute,
  privacyMonitorRoute,
  addAccountRoute,
  manageAccountsRoute,
  chatInsightsRoute,
  behavioralAlertsRoute,
]);

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
} as any);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
