import type { Settings } from '@shared/types';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/Button';
import { ConfirmProvider, LoadingBlock, ToastProvider } from '@/components/ui/Feedback';
import { ActionsProvider } from '@/features/actions/ActionsProvider';
import { LoginScreen } from '@/features/auth/LoginScreen';
import { DefaultPasswordPrompt } from '@/features/auth/PasswordDialogs';
import { AnalysisPage } from '@/features/analysis/AnalysisPage';
import { ContactDetailPage } from '@/features/contacts/ContactDetailPage';
import { ContactsPage } from '@/features/contacts/ContactsPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { HelpPage } from '@/features/help/HelpPage';
import { MaterialDetailPage } from '@/features/materials/MaterialDetailPage';
import { MaterialsPage } from '@/features/materials/MaterialsPage';
import { ServiceDetailPage } from '@/features/services/ServiceDetailPage';
import { SalesPage } from '@/features/services/SalesPage';
import { MissingRatesDialog } from '@/features/settings/MissingRatesDialog';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { WelcomeScreen } from '@/features/settings/WelcomeScreen';
import { TransactionsPage } from '@/features/transactions/TransactionsPage';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CurrenciesProvider } from '@/lib/currencies';
import { I18nProvider, tGlobal, useT } from '@/lib/i18n';
import { SettingsProvider, useSettings } from '@/lib/settings';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-screen items-center justify-center bg-slate-100 p-6">
        <div className="card max-w-lg p-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
            <AlertTriangle size={28} />
          </div>
          <h1 className="text-xl font-semibold text-slate-900">{tGlobal('This screen had a problem')}</h1>
          <p className="mt-2 text-slate-500">{tGlobal('Your data is safe. Press the button below to reload the program.')}</p>
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-left font-mono text-xs text-slate-500">{this.state.error.message}</p>
          <Button
            variant="primary"
            icon={RotateCcw}
            className="mt-6"
            onClick={() => {
              window.location.hash = '#/';
              window.location.reload();
            }}
          >
            {tGlobal('Reload')}
          </Button>
        </div>
      </div>
    );
  }
}

/** The login screen, then the program (with the question about the default password). */
function Gate() {
  const { status } = useAuth();
  const { loaded } = useSettings();
  const t = useT();
  if (!status || !loaded) return <LoadingBlock className="h-screen" label={t('Opening Item Management…')} />;
  if (!status.loggedIn) return <LoginScreen />;
  return (
    <CurrenciesProvider>
      <Shell />
      <DefaultPasswordPrompt />
    </CurrenciesProvider>
  );
}

function Shell() {
  const { settings } = useSettings();
  if (!settings.onboarded) return <WelcomeScreen />;
  return (
    <ActionsProvider>
      <AppLayout>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/sales" element={<SalesPage />} />
          <Route path="/services/:id" element={<ServiceDetailPage />} />
          <Route path="/materials" element={<MaterialsPage />} />
          <Route path="/materials/:id" element={<MaterialDetailPage />} />
          <Route path="/contacts" element={<ContactsPage />} />
          <Route path="/contacts/:id" element={<ContactDetailPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/analysis" element={<AnalysisPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppLayout>
      <MissingRatesDialog />
    </ActionsProvider>
  );
}

export function App({ initialSettings }: { initialSettings?: Settings | null }) {
  return (
    <ErrorBoundary>
      <I18nProvider>
        <SettingsProvider initial={initialSettings}>
          <ConfirmProvider>
            <ToastProvider>
              <AuthProvider>
                <HashRouter>
                  <Gate />
                </HashRouter>
              </AuthProvider>
            </ToastProvider>
          </ConfirmProvider>
        </SettingsProvider>
      </I18nProvider>
    </ErrorBoundary>
  );
}
