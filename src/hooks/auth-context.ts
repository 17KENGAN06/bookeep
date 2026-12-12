import { createContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';

export type AuthContextValue = {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  isAdmin: boolean;
  adminReady: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  /** Signs in with the ID token from Google's own "Continue as …" button. */
  signInWithGoogleToken: (credential: string) => Promise<void>;
  /** Emails a one-time sign-in link and code; creates the account if there is none yet. */
  sendEmailLink: (email: string) => Promise<void>;
  /** Signs in with the code from that email. */
  verifyEmailCode: (email: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);
