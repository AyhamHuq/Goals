import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import App from './App';
import { AppThemeProvider } from './context/ThemeContext';
import { UserProvider } from './context/UserContext';
import { PeriodProvider } from './context/PeriodContext';
import { ToastProvider } from './components/Toast';
import { PracticeProvider } from './practice/PracticeProvider';
import { dropPracticeLink } from './practice/practiceMode';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SandboxBanner } from './components/SandboxBanner';
import { registerServiceWorker } from './utils/pushNotifications';
import { mainAppUrl } from './utils/adminHost';
import { installGlobalErrorHandlers } from './utils/errorReporter';

// The separate admin site is retired: its hostnames send people to Manage group in the main app
// (Caddy redirects them too; this covers the time before that is in place).
const mainApp = mainAppUrl(window.location);

if (mainApp) {
  window.location.replace(mainApp);
} else {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 30_000,
      },
    },
  });

  installGlobalErrorHandlers();
  registerServiceWorker();
  dropPracticeLink();

  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <AppThemeProvider>
        <PracticeProvider client={queryClient}>
          <BrowserRouter>
            <UserProvider>
              <PeriodProvider>
                <ToastProvider>
                  <SandboxBanner />
                  <ErrorBoundary>
                    <App />
                  </ErrorBoundary>
                </ToastProvider>
              </PeriodProvider>
            </UserProvider>
          </BrowserRouter>
        </PracticeProvider>
      </AppThemeProvider>
    </React.StrictMode>
  );
}
