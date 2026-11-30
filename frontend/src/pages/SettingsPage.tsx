import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, KeyRound, LogOut, ShieldCheck, UserCircle2 } from 'lucide-react'
import { api } from '../lib/api'
import { queryKeys } from '../lib/queryKeys'
import { useAuth } from '../context/AuthContext'
import { AuditList } from '../components/AuditList'
import { ErrorBanner } from '../components/ErrorBanner'
import { useToast } from '../components/ToastProvider'

const AUDIT_FILTERS = [
  { value: '', label: 'All' },
  { value: 'sales_entry', label: 'Sales' },
  { value: 'payment', label: 'Payments' },
  { value: 'expense', label: 'Expenses' },
  { value: 'product', label: 'Products' },
  { value: 'product_category', label: 'Categories' },
  { value: 'business', label: 'Business' },
]

export function SettingsPage() {
  const { user, setUser, logout } = useAuth()
  const qc = useQueryClient()
  const { notify } = useToast()

  const [bizName, setBizName] = useState(user?.business.name ?? '')
  const [bizAddress, setBizAddress] = useState(user?.business.address ?? '')
  const [bizOpening, setBizOpening] = useState(user?.business.opening_date ?? '')

  const [ownerName, setOwnerName] = useState(user?.name ?? '')
  const [reminderEnabled, setReminderEnabled] = useState(user?.daily_reminder_enabled ?? false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [pwError, setPwError] = useState<string | null>(null)

  const [auditEntity, setAuditEntity] = useState('')

  useEffect(() => {
    if (user) {
      setBizName(user.business.name)
      setBizAddress(user.business.address ?? '')
      setBizOpening(user.business.opening_date ?? '')
      setOwnerName(user.name)
      setReminderEnabled(user.daily_reminder_enabled)
    }
  }, [user])

  const auditQ = useQuery({
    queryKey: queryKeys.auditLogs({ entity_type: auditEntity || undefined, limit: 80 }),
    queryFn: () => api.listAuditLogs({ entity_type: auditEntity || undefined, limit: 80 }),
  })

  const bizMut = useMutation({
    mutationFn: () =>
      api.updateBusiness({
        name: bizName.trim(),
        address: bizAddress.trim() || null,
        opening_date: bizOpening || null,
      }),
    onSuccess: async (updatedBiz) => {
      if (user) setUser({ ...user, business: updatedBiz })
      await qc.invalidateQueries({ queryKey: ['auditLogs'] })
      notify('Business details saved.')
    },
  })

  const profileMut = useMutation({
    mutationFn: () =>
      api.updateProfile({
        name: ownerName.trim(),
        daily_reminder_enabled: reminderEnabled,
      }),
    onSuccess: (updatedUser) => {
      setUser(updatedUser)
      notify('Profile preferences saved.')
    },
  })

  const pwMut = useMutation({
    mutationFn: () => api.changePassword(currentPassword, newPassword),
    onSuccess: async () => {
      setCurrentPassword('')
      setNewPassword('')
      setPwError(null)
      await qc.invalidateQueries({ queryKey: ['auditLogs'] })
      notify('Password updated. Other devices have been signed out.')
    },
  })

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault()
    setPwError(null)
    if (newPassword.length < 10) {
      setPwError('Your new password must be at least 10 characters long.')
      return
    }
    pwMut.mutate()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-[var(--text-primary)]">Settings</h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            Manage Star Treats details, account security, and activity history.
          </p>
        </div>
        <button type="button" onClick={() => void logout()} className="sf-btn-secondary lg:hidden">
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign Out
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Business Details */}
        <section className="sf-card p-5">
          <div className="flex items-center gap-2.5">
            <Building2 className="h-5 w-5 text-[var(--accent-secondary)]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Business Details</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (bizName.trim()) bizMut.mutate()
            }}
            className="mt-4 space-y-4"
          >
            <div>
              <label htmlFor="biz-name" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Business Name
              </label>
              <input
                id="biz-name"
                type="text"
                required
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                className="sf-input"
              />
            </div>
            <div>
              <label htmlFor="biz-addr" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Address (optional)
              </label>
              <input
                id="biz-addr"
                type="text"
                value={bizAddress}
                onChange={(e) => setBizAddress(e.target.value)}
                placeholder="e.g. 12 Bakery Lane, Lekki, Lagos"
                className="sf-input"
              />
            </div>
            <div>
              <label htmlFor="biz-open" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Opening Date (optional)
              </label>
              <input
                id="biz-open"
                type="date"
                value={bizOpening}
                onChange={(e) => setBizOpening(e.target.value)}
                className="sf-input"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 py-3 text-sm">
              <div>
                <span className="text-xs text-[var(--text-muted)]">Currency</span>
                <p className="font-semibold text-[var(--text-primary)]">{user?.business.currency ?? 'NGN'} (₦)</p>
              </div>
              <div>
                <span className="text-xs text-[var(--text-muted)]">Timezone</span>
                <p className="font-semibold text-[var(--text-primary)]">{user?.business.timezone ?? 'Africa/Lagos'}</p>
              </div>
            </div>
            <ErrorBanner error={bizMut.error} />
            <button type="submit" disabled={bizMut.isPending} className="sf-btn-primary w-full sm:w-auto">
              {bizMut.isPending ? 'Saving…' : 'Save Business Details'}
            </button>
          </form>
        </section>

        {/* Owner Profile & Password */}
        <div className="space-y-5">
          <section className="sf-card p-5">
            <div className="flex items-center gap-2.5">
              <UserCircle2 className="h-5 w-5 text-[var(--accent-secondary)]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[var(--text-primary)]">Owner Profile</h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (ownerName.trim()) profileMut.mutate()
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label htmlFor="owner-name" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                  Full Name
                </label>
                <input
                  id="owner-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="sf-input"
                />
              </div>
              <div>
                <span className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">Email Address</span>
                <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-3 text-sm text-[var(--text-secondary)]">
                  {user?.email}
                </p>
              </div>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3.5 text-sm">
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                  className="sf-checkbox mt-0.5 h-5 w-5 shrink-0"
                />
                <span>
                  <strong className="block font-semibold text-[var(--text-primary)]">Daily recording reminder</strong>
                  <span className="text-xs text-[var(--text-muted)]">
                    Saved as your preference for future reminder notifications.
                  </span>
                </span>
              </label>
              <ErrorBanner error={profileMut.error} />
              <button type="submit" disabled={profileMut.isPending} className="sf-btn-primary w-full sm:w-auto">
                {profileMut.isPending ? 'Saving…' : 'Save Profile'}
              </button>
            </form>
          </section>

          <section className="sf-card p-5">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-[var(--accent-secondary)]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[var(--text-primary)]">Change Password</h2>
            </div>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Updating your password signs out other active devices.
            </p>

            <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="cur-pw" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                  Current Password
                </label>
                <input
                  id="cur-pw"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="sf-input"
                />
              </div>
              <div>
                <label htmlFor="new-pw" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                  New Password
                </label>
                <p id="new-pw-hint" className="mb-1.5 text-xs text-[var(--text-muted)]">
                  Must be at least 10 characters long.
                </p>
                <input
                  id="new-pw"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  aria-describedby="new-pw-hint"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="sf-input"
                />
              </div>
              {pwError && <ErrorBanner error={new Error(pwError)} />}
              <ErrorBanner error={pwMut.error} />
              <button type="submit" disabled={pwMut.isPending} className="sf-btn-secondary w-full sm:w-auto">
                {pwMut.isPending ? 'Updating…' : 'Update Password'}
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* Human-Readable Activity & Audit Trail */}
      <section className="sf-card p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Activity History</h2>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              A permanent record of sales, expenses, price updates, and settings changes.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {AUDIT_FILTERS.map((f) => {
            const active = auditEntity === f.value
            return (
              <button
                key={f.value || 'all'}
                type="button"
                onClick={() => setAuditEntity(f.value)}
                aria-pressed={active}
                className={`min-h-[40px] rounded-xl border px-3.5 text-sm font-semibold transition ${
                  active
                    ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f.label}
              </button>
            )
          })}
        </div>

        <ErrorBanner error={auditQ.error} className="mt-4" />

        <div className="mt-4">
          <AuditList
            logs={auditQ.data ?? []}
            loading={auditQ.isLoading}
            emptyText="No activity events recorded for this filter yet."
          />
        </div>
      </section>
    </div>
  )
}
