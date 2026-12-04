import {
  BarChart3,
  CircleHelp,
  LayoutDashboard,
  LogOut,
  Package,
  PackagePlus,
  Plus,
  ReceiptText,
  Settings as SettingsIcon,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useActions } from '@/features/actions/ActionsProvider';
import { msg } from '@shared/i18n';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';

const NAV: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: '/', label: msg('Home'), icon: LayoutDashboard, end: true },
  { to: '/sales', label: msg('Services & sales'), icon: ReceiptText },
  { to: '/materials', label: msg('Materials'), icon: Package },
  { to: '/contacts', label: msg('Contacts'), icon: Users },
  { to: '/transactions', label: msg('Transactions'), icon: Wallet },
  { to: '/analysis', label: msg('Analysis'), icon: BarChart3 },
];

function NavItem({ to, label, icon: Icon, end }: { to: string; label: string; icon: LucideIcon; end?: boolean }) {
  const t = useT();
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          // min-h (not h): long labels in some languages wrap to two lines instead of overflowing.
          'group flex min-h-[2.75rem] items-center gap-3 rounded-xl px-3 py-1 text-[0.95rem] font-medium leading-tight transition-colors',
          isActive ? 'bg-white/[0.12] text-white' : 'text-slate-300 hover:bg-white/[0.06] hover:text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
              isActive ? 'bg-brand-500 text-white shadow-sm' : 'text-slate-400 group-hover:text-slate-200',
            )}
          >
            <Icon size={18} />
          </span>
          <span className="min-w-0">{t(label)}</span>
        </>
      )}
    </NavLink>
  );
}

export function AppLayout({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const t = useT();
  const actions = useActions();
  const { logout } = useAuth();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  // Start each screen at the top.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="flex h-screen print:block print:h-auto">
      <aside className="flex w-60 shrink-0 flex-col bg-slate-900 px-3 py-4 print:hidden xl:w-64">
        <div className="mb-5 flex items-center gap-3 px-2">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-lg shadow-brand-900/40">
            <Package size={21} strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[0.95rem] font-semibold text-white">Item Management</div>
            <div className="truncate text-xs text-slate-400">{settings.businessName || t('My business')}</div>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-1 gap-2 px-1">
          <button
            type="button"
            onClick={() => actions.newSale()}
            className="flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 py-2 text-center leading-tight bg-brand-500 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-400"
          >
            <Plus size={17} strokeWidth={2.5} /> {t('New sale')}
          </button>
          <button
            type="button"
            onClick={() => actions.newPurchase()}
            className="flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 py-2 text-center leading-tight bg-white/[0.08] text-sm font-semibold text-slate-100 transition hover:bg-white/[0.14]"
          >
            <PackagePlus size={17} /> {t('New material order')}
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1">
          {NAV.map((item) => (
            <NavItem key={item.to} {...item} />
          ))}
        </nav>

        <div className="flex flex-col gap-1 border-t border-white/10 pt-3">
          <NavItem to="/help" label={msg('Help & guide')} icon={CircleHelp} />
          <NavItem to="/settings" label={msg('Settings & backup')} icon={SettingsIcon} />
          <button
            type="button"
            onClick={() => void logout()}
            className="group flex min-h-[2.75rem] items-center gap-3 rounded-xl px-3 py-1 text-left text-[0.95rem] font-medium leading-tight text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 group-hover:text-slate-200">
              <LogOut size={18} />
            </span>
            <span className="min-w-0">{t('Log out')}</span>
          </button>
        </div>
      </aside>

      <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto print:overflow-visible">
        <div className="mx-auto max-w-[1440px] px-7 py-6 print:max-w-none print:p-0 xl:px-9">{children}</div>
      </main>
    </div>
  );
}
