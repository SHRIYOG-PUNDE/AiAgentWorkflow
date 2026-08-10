import { useState } from 'react';
import { useRouter } from 'next/router';
import { useSignInEmailPassword, useSignUpEmailPassword, useAuthenticationStatus } from '@nhost/react';
import { useEffect } from 'react';

export default function Login() {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const router = useRouter();

  const { signInEmailPassword, isLoading: signingIn, isError: signInError, error: signInErrObj } =
    useSignInEmailPassword();
  const { signUpEmailPassword, isLoading: signingUp, isError: signUpError, error: signUpErrObj } =
    useSignUpEmailPassword();
  const { isAuthenticated } = useAuthenticationStatus();

  useEffect(() => {
    if (isAuthenticated) router.replace('/');
  }, [isAuthenticated, router]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (mode === 'signin') {
      await signInEmailPassword(email, password);
    } else {
      await signUpEmailPassword(email, password);
    }
  }

  const busy = signingIn || signingUp;
  const err = signInError ? signInErrObj?.message : signUpError ? signUpErrObj?.message : null;

  return (
    <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
      <div className="card" style={{ width: 360 }}>
        <div className="brand" style={{ marginBottom: 18 }}>
          <span className="brand-dot" />
          AGENT WORKFLOW BUILDER
        </div>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="eyebrow" htmlFor="email">
            Email
          </label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <label className="eyebrow" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {err && (
            <p style={{ color: 'var(--status-failed)', fontSize: 13, margin: '4px 0 0' }}>{err}</p>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy} style={{ marginTop: 8 }}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
        <button
          className="btn"
          style={{ marginTop: 10, width: '100%' }}
          onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
        >
          {mode === 'signin' ? 'Need an account? Sign up' : 'Have an account? Sign in'}
        </button>
        <p className="eyebrow" style={{ marginTop: 16 }}>
          New accounts aren&apos;t auto-attached to an organization — an owner adds you via org_members.
        </p>
      </div>
    </div>
  );
}
