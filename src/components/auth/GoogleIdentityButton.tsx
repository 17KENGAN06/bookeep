import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { env } from '@/config/env';
import { GoogleButton } from '@/components/auth/GoogleButton';

type GoogleIdentity = {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_button?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type: 'standard';
      theme: 'outline' | 'filled_black';
      size: 'large';
      shape: 'pill';
      text: 'continue_with' | 'signin_with';
      width: number;
      locale?: string;
    },
  ) => void;
};

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } };
  }
}

const SCRIPT_ID = 'google-identity-services';
const SCRIPT_URL = 'https://accounts.google.com/gsi/client';
// Google's iframe is ~40px high; if it never shows up, the plain redirect button stands in.
const RENDER_TIMEOUT_MS = 6000;

/**
 * iPhone and iPad (every browser there is Safari underneath) block Google's cookies inside the
 * button's iframe: it never shows the account and asks to sign in again in a popup. The normal
 * redirect to Google works there and shows the account chooser, so those devices use it.
 */
function isAppleTouchDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

type Props = {
  /** ID token from Google's button: signs in without leaving the page. */
  onCredential: (credential: string) => void;
  /** Plain OAuth redirect: used when Google's button cannot load (blocked script, no client id). */
  onRedirect: () => void;
  onError: () => void;
  busy?: boolean;
};

/**
 * Google's own button: shows "Continue as <name>" with the account's photo when the visitor is
 * signed in to Google in this browser. Falls back to the site's redirect button.
 */
export function GoogleIdentityButton({ onCredential, onRedirect, onError, busy = false }: Props) {
  const { i18n } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const credentialRef = useRef(onCredential);
  const errorRef = useRef(onError);
  const [failed, setFailed] = useState(() => !env.googleClientId || isAppleTouchDevice());
  const [ready, setReady] = useState(false);
  const locale = i18n.resolvedLanguage ?? 'en';

  useEffect(() => {
    credentialRef.current = onCredential;
    errorRef.current = onError;
  }, [onCredential, onError]);

  useEffect(() => {
    if (failed) return;
    let cancelled = false;
    const container = containerRef.current;

    const render = () => {
      const identity = window.google?.accounts.id;
      if (cancelled || !identity || !container) return;
      container.replaceChildren();
      identity.initialize({
        client_id: env.googleClientId,
        cancel_on_tap_outside: true,
        callback: ({ credential }) => {
          if (credential) credentialRef.current(credential);
          else errorRef.current();
        },
      });
      identity.renderButton(container, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: Math.min(400, Math.max(200, Math.floor(container.clientWidth))),
        locale,
      });
    };

    // Ready once Google's iframe is in place and has a size.
    const observer = new MutationObserver(() => {
      if (container?.querySelector('iframe')) {
        setReady(true);
        observer.disconnect();
      }
    });
    if (container) observer.observe(container, { childList: true, subtree: true });
    const timer = window.setTimeout(() => {
      if (!container?.querySelector('iframe')) setFailed(true);
    }, RENDER_TIMEOUT_MS);
    const fail = () => setFailed(true);

    let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (window.google?.accounts.id) {
      render();
    } else {
      if (!script) {
        script = document.createElement('script');
        script.id = SCRIPT_ID;
        script.src = SCRIPT_URL;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', render);
      script.addEventListener('error', fail);
    }

    return () => {
      cancelled = true;
      observer.disconnect();
      window.clearTimeout(timer);
      script?.removeEventListener('load', render);
      script?.removeEventListener('error', fail);
    };
  }, [locale]);

  if (failed) return <GoogleButton onClick={onRedirect} disabled={busy} variant="light" />;

  return (
    <div className="relative">
      {/* Same height as Google's button, so nothing jumps while it loads. */}
      <div
        ref={containerRef}
        className="flex min-h-11 w-full justify-center overflow-hidden rounded-full [color-scheme:light]"
      />
      {!ready ? <div aria-hidden className="pointer-events-none absolute inset-0 animate-pulse rounded-full bg-surface-2/70" /> : null}
      {busy ? <div aria-hidden className="absolute inset-0 cursor-wait rounded-full bg-bg/50" /> : null}
    </div>
  );
}
