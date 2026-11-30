import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  BarChart3,
  ClipboardPlus,
  Cookie,
  Home,
  LogOut,
  ReceiptText,
  Settings,
  Sparkles,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'
import { queryKeys } from '../lib/queryKeys'

const PRIMARY_NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/daily', label: 'Record', icon: ClipboardPlus, end: false },
  { to: '/transactions', label: 'Ledger', icon: ReceiptText, end: false },
  { to: '/products', label: 'Menu', icon: Cookie, end: false },
  { to: '/summaries', label: 'Reports', icon: BarChart3, end: false },
]

export function Layout() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const isFocusedRecord = location.pathname === '/daily'

  const { data: activeProducts } = useQuery({
    queryKey: queryKeys.products({ status: 'active' }),
    queryFn: () => api.listProducts({ status: 'active' }),
    staleTime: 60_000,
  })

  const placeholderCount = activeProducts?.filter((p) => p.is_placeholder_price).length ?? 0

  return (
    <div className="min-h-dvh bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Compact Desktop Sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:flex">
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-5 py-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[#fff9f2]">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="font-display truncate text-lg leading-tight text-[var(--text-primary)]">
              Star Finance
            </p>
            <p className="truncate text-xs font-medium text-[var(--text-muted)]">
              {user?.business.name ?? 'Star Treats'}
            </p>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-3 py-4">
          {PRIMARY_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-semibold transition ${
                  isActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
                }`
              }
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
              {to === '/products' && placeholderCount > 0 && (
                <span className="ml-auto rounded-full bg-[var(--status-warning-soft)] px-2 py-0.5 text-xs font-bold text-[#f0be74]">
                  {placeholderCount}
                </span>
              )}
            </NavLink>
          ))}

          <div className="my-3 border-t border-[var(--border-subtle)]" />

          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-semibold transition ${
                isActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
              }`
            }
          >
            <Settings className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Settings</span>
          </NavLink>
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-4">
          <div className="mb-3 rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2.5">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{user?.name}</p>
            <p className="truncate text-xs text-[var(--text-muted)]">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="sf-btn-secondary w-full text-sm"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Top Header (hidden during focused Record workflow which provides its own clean Back header) */}
      {!isFocusedRecord && (
        <header className="no-print sf-safe-top sticky top-0 z-30 flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/95 px-4 pb-3 backdrop-blur-md lg:hidden">
          <Link to="/" className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[#fff9f2]">
              <Sparkles className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="font-display block truncate text-lg leading-none text-[var(--text-primary)]">
                Star Finance
              </span>
              <span className="mt-0.5 block truncate text-xs text-[var(--text-muted)]">
                {user?.business.name ?? 'Star Treats'}
              </span>
            </div>
          </Link>

          <NavLink
            to="/settings"
            aria-label="Settings"
            className={({ isActive }) =>
              `inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition ${
                isActive
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`
            }
          >
            <Settings className="h-5 w-5" aria-hidden="true" />
          </NavLink>
        </header>
      )}

      {/* Main Content */}
      <main
        className={`lg:pl-60 ${
          isFocusedRecord ? 'pb-44 lg:pb-32' : 'pb-28 lg:pb-12'
        }`}
      >
        <div className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </div>
      </main>

      {/* Fixed Mobile Bottom Navigation (5 destinations; hidden inside focused /daily recording workflow) */}
      {!isFocusedRecord && (
        <nav
          aria-label="Mobile navigation"
          className="no-print sf-bottom-bar fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 pt-2 backdrop-blur-md lg:hidden"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
            {PRIMARY_NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="leading-none">{label}</span>
                {to === '/products' && placeholderCount > 0 && (
                  <span
                    aria-label={`${placeholderCount} prices need confirmation`}
                    className="absolute top-1.5 right-3 h-2 w-2 rounded-full bg-[var(--status-warning)]"
                  />
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  )
}
