import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, Mail, MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthReadNotice } from '@/components/auth/AuthReadNotice';
import { AuthDivider } from '@/components/auth/GoogleButton';
import { GoogleIdentityButton } from '@/components/auth/GoogleIdentityButton';
import { Button } from '@/components/common/Button';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { Field, fieldControlClass } from '@/components/common/Field';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/utils/cn';
import { safeNextPath, setAuthNext } from '@/utils/auth';

// Supabase lets one address ask for a new email once a minute.
const RESEND_SECONDS = 60;

function isRateLimited(error: unknown) {
  const value = error as { status?: number; code?: string } | null;
  return value?.status === 429 || value?.code === 'over_email_send_rate_limit';
}

export function LoginPage() {
  const { t } = useTranslation();
  const { signIn, signInWithGoogle, signInWithGoogleToken, sendEmailLink, verifyEmailCode, user, isLoading, isConfigured } =
    useAuth();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const forReading = params.get('reason') === 'read';
  const keep = `?next=${encodeURIComponent(next)}${forReading ? '&reason=read' : ''}`;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  // Google leads; the email form opens on request, and the password field inside it on request too.
  const [emailOpen, setEmailOpen] = useState(false);
  const [withPassword, setWithPassword] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  if (isLoading) {
    return <div className="min-h-[40vh]" />;
  }

  if (user) {
    return <Navigate to={next} replace />;
  }

  async function sendLink(address: string) {
    setError(null);
    setSubmitting(true);
    // The link opens /auth/callback, which sends the reader on to this page's "next".
    setAuthNext(next);
    try {
      await sendEmailLink(address);
      setSentTo(address.trim().toLowerCase());
      setCode('');
      setCooldown(RESEND_SECONDS);
    } catch (reason) {
      if (isRateLimited(reason)) {
        setError(t('auth.emailRateLimit'));
        if (!sentTo) setSentTo(address.trim().toLowerCase());
      } else {
        setError(t('auth.emailLinkError'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!withPassword) {
      await sendLink(email);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch {
      setError(t('auth.loginError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function onCode(event: FormEvent) {
    event.preventDefault();
    if (!sentTo) return;
    setError(null);
    setSubmitting(true);
    try {
      await verifyEmailCode(sentTo, code);
    } catch {
      setError(t('auth.codeError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function onGoogleToken(credential: string) {
    setError(null);
    setSubmitting(true);
    try {
      await signInWithGoogleToken(credential);
    } catch {
      setError(t('auth.googleError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function onGoogle() {
    setError(null);
    setAuthNext(next);
    try {
      await signInWithGoogle();
    } catch {
      setError(t('auth.googleError'));
    }
  }

  const errorBox = error ? (
    <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm font-medium text-danger">
      {error}
    </p>
  ) : null;

  return (
    <AuthShell title={t('auth.loginHeading')} lead={t('auth.loginLead')}>
      <DocumentTitle title={t('auth.loginTitle')} noindex />
      {forReading ? <AuthReadNotice /> : null}
      {!isConfigured ? (
        <p className="mt-6 rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-sm text-muted">
          {t('auth.notConfigured')}
        </p>
      ) : sentTo ? (
        <div className="mt-8 space-y-5">
          <div className="flex gap-3 rounded-2xl border border-line bg-surface-2/60 px-4 py-4">
            <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
            <div>
              <p className="font-semibold text-ink">{t('auth.emailSentTitle')}</p>
              <p className="mt-1 text-sm text-muted">{t('auth.emailSentBody', { email: sentTo })}</p>
            </div>
          </div>
          <form className="space-y-4" onSubmit={(event) => void onCode(event)}>
            <Field label={t('auth.codeLabel')}>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,12}"
                maxLength={12}
                required
                className={cn(fieldControlClass, 'font-mono text-lg tracking-[0.3em]')}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/[^0-9 ]/g, ''))}
              />
            </Field>
            {errorBox}
            <Button type="submit" className="w-full !min-h-[3.25rem]" isLoading={submitting}>
              {t('auth.codeSubmit')}
            </Button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <button
              type="button"
              className="text-link disabled:cursor-not-allowed disabled:opacity-50"
              disabled={cooldown > 0 || submitting}
              onClick={() => void sendLink(sentTo)}
            >
              {cooldown > 0 ? t('auth.resendIn', { seconds: cooldown }) : t('auth.resend')}
            </button>
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setSentTo(null);
                setError(null);
              }}
            >
              {t('auth.changeEmail')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-8 space-y-5">
          <GoogleIdentityButton
            onCredential={(credential) => void onGoogleToken(credential)}
            onRedirect={() => void onGoogle()}
            onError={() => setError(t('auth.googleError'))}
            busy={submitting}
          />
          <AuthDivider />
          {!emailOpen ? (
            <>
              {errorBox}
              <button
                type="button"
                aria-expanded={false}
                className="mx-auto flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[0.9375rem] font-medium text-muted transition-colors hover:text-ink focus-visible:text-ink"
                onClick={() => {
                  setEmailOpen(true);
                  setError(null);
                }}
              >
                <Mail className="h-4 w-4" aria-hidden />
                {t('auth.continueWithEmail')}
                <ChevronDown className="h-4 w-4 opacity-60" aria-hidden />
              </button>
            </>
          ) : (
            <div className="auth-email-open space-y-5">
              <form className="space-y-4" onSubmit={(event) => void onSubmit(event)}>
                <Field label={t('auth.email')}>
                  <input
                    type="email"
                    autoComplete="email"
                    autoFocus
                    required
                    className={fieldControlClass}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </Field>
                <div
                  className={cn(
                    'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
                    withPassword ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                  )}
                  aria-hidden={!withPassword}
                >
                  <div className="overflow-hidden">
                    <Field label={t('auth.password')}>
                      <input
                        type="password"
                        autoComplete="current-password"
                        required={withPassword}
                        disabled={!withPassword}
                        tabIndex={withPassword ? 0 : -1}
                        className={fieldControlClass}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                      />
                    </Field>
                  </div>
                </div>
                {errorBox}
                <Button type="submit" className="w-full !min-h-[3.25rem]" isLoading={submitting}>
                  {withPassword ? t('auth.loginSubmit') : t('auth.emailLinkSubmit')}
                </Button>
                {withPassword ? null : <p className="text-xs text-muted">{t('auth.emailLinkHint')}</p>}
              </form>
              <button
                type="button"
                aria-expanded={withPassword}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-ink"
                onClick={() => {
                  setWithPassword((value) => !value);
                  setError(null);
                }}
              >
                {withPassword ? t('auth.passwordHide') : t('auth.passwordToggle')}
                <ChevronDown className={cn('h-4 w-4 transition-transform', withPassword && 'rotate-180')} aria-hidden />
              </button>
            </div>
          )}
          <p className="text-sm text-muted">
            {t('auth.noAccount')}{' '}
            <Link to={`/register${keep}`} className="text-link">
              {t('auth.registerLink')}
            </Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
