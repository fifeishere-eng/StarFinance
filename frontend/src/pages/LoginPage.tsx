import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Lock, Sparkles } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { ErrorBanner } from '../components/ErrorBanner'

export function LoginPage() {
  const { user, loading, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from || '/'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [emailTouched, setEmailTouched] = useState(false)

  if (!loading && user) {
    return <Navigate to={from} replace />
  }

  const emailInvalid =
    emailTouched && (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setEmailTouched(true)
    if (!email.trim() || !password) return
    setSubmitting(true)
    try {
      await login(email.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-start bg-[var(--bg-app)] px-4 pt-12 pb-10 sm:justify-center sm:pt-6">
      <div className="w-full max-w-md">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-primary)] text-[#fff9f2] shadow-lg">
            <Sparkles className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="font-display text-3xl text-[var(--text-primary)]">Star Finance</h1>
          <p className="mt-1.5 text-[15px] text-[var(--text-secondary)]">
            Simple daily sales and expense tracking for Star Treats
          </p>
        </div>

        <div className="sf-card p-6 sm:p-7">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">Sign in</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Enter your Star Treats owner email and password.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setEmailTouched(true)}
                aria-invalid={emailInvalid ? 'true' : 'false'}
                aria-describedby={emailInvalid ? 'login-email-error' : undefined}
                placeholder="owner@startreats.ng"
                className="sf-input"
              />
              {emailInvalid && (
                <p id="login-email-error" className="mt-1.5 text-sm text-[#f39a91]">
                  Enter a valid email address such as owner@startreats.ng.
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="password" className="block text-sm font-semibold text-[var(--text-secondary)]">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-pressed={showPassword}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-[var(--accent-secondary)] transition hover:bg-[var(--bg-surface-2)]"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                      Hide password
                    </>
                  ) : (
                    <>
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      Show password
                    </>
                  )}
                </button>
              </div>
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                enterKeyHint="done"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid="false"
                placeholder="Enter your password"
                className="sf-input"
              />
            </div>

            <ErrorBanner error={error} />

            <button type="submit" disabled={submitting} className="sf-btn-primary w-full text-base">
              <Lock className="h-4.5 w-4.5" aria-hidden="true" />
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-[var(--text-muted)]">
          Nigerian Naira (₦) · Africa/Lagos
        </p>
      </div>
    </div>
  )
}
