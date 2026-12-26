import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, KeyRound } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAuth } from '../contexts/AuthContext';
import { ApiClientError, invitationApi } from '../services/api';
import type { InvitationPreview } from '../types/auth';

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const { acceptInvitation } = useAuth();
  const navigate = useNavigate();

  const [token, setToken] = useState(searchParams.get('token') || '');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const verifyToken = async (rawToken: string) => {
    const trimmed = rawToken.trim();
    if (!trimmed) return;
    setChecking(true);
    setVerifyError(null);
    try {
      const data = await invitationApi.verify(trimmed);
      setPreview(data);
      setFullName(data.inviteeName);
      if (data.inviteeEmail) setEmail(data.inviteeEmail);
      if (data.inviteePhone) setPhone(data.inviteePhone);
    } catch (err) {
      setPreview(null);
      setVerifyError(err instanceof ApiClientError ? err.message : 'Unable to verify invitation.');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    const queryToken = searchParams.get('token');
    if (queryToken) {
      void verifyToken(queryToken);
    }
  }, [searchParams]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!token.trim() || !username.trim()) {
      setSubmitError('Invitation token and username are required.');
      return;
    }
    if (password.length < 8) {
      setSubmitError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setSubmitError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await acceptInvitation({
        token: token.trim(),
        fullName: fullName.trim() || undefined,
        username: username.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        password,
        confirmPassword,
      });
      navigate('/overview', { replace: true });
    } catch (err) {
      setSubmitError(
        err instanceof ApiClientError ? err.message : 'Failed to accept invitation.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col justify-between px-4 py-8">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <BrandLogo />
        <ThemeToggle />
      </div>

      <div className="mx-auto w-full max-w-[480px] my-8">
        <div className="saas-card p-7 sm:p-8">
          <div className="mb-6 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted border border-border text-ink">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-ink">Accept Staff Invitation</h1>
              <p className="mt-1 text-xs text-ink-secondary">
                Enter the single-use invitation token provided by your business owner.
              </p>
            </div>
          </div>

          {/* Token lookup */}
          <div className="mb-5 space-y-2">
            <label htmlFor="invite-token" className="block text-xs font-medium text-ink-secondary">
              Invitation Token
            </label>
            <div className="flex gap-2">
              <input
                id="invite-token"
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste invitation token"
                className="saas-input"
              />
              <button
                type="button"
                disabled={checking || !token.trim()}
                onClick={() => void verifyToken(token)}
                className="saas-btn-secondary shrink-0"
              >
                {checking ? 'Checking...' : 'Verify'}
              </button>
            </div>
          </div>

          {verifyError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3 text-xs text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{verifyError}</span>
            </div>
          )}

          {preview && (
            <div className="mb-5 rounded-xl border border-success/30 bg-success/10 p-3.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-success">
                <CheckCircle2 className="h-4 w-4" />
                <span>Valid invitation for {preview.businessName}</span>
              </div>
              <div className="mt-1.5 text-ink-secondary">
                Invited as <strong className="text-ink">{preview.staffTitle}</strong> · Expires{' '}
                {new Date(preview.expiresAt).toLocaleString()}
              </div>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3 text-xs text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <form onSubmit={handleAccept} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="acc-name" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Full Name
                </label>
                <input
                  id="acc-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ravi Kumar"
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="acc-username" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Choose Username *
                </label>
                <input
                  id="acc-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ravi.driver"
                  className="saas-input"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="acc-email" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Email (optional)
                </label>
                <input
                  id="acc-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="acc-phone" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Phone (optional)
                </label>
                <input
                  id="acc-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="saas-input"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="acc-pass" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Password * (min 8)
                </label>
                <input
                  id="acc-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="acc-confirm" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Confirm Password *
                </label>
                <input
                  id="acc-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="saas-input"
                />
              </div>
            </div>

            <button type="submit" disabled={submitting} className="saas-btn-primary w-full mt-2">
              <span>{submitting ? 'Joining Workspace...' : 'Create Staff Account'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 border-t border-border pt-5 text-center text-xs text-ink-secondary">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-accent hover:underline">
              Back to Sign In
            </Link>
          </div>
        </div>
      </div>

      <div className="text-center text-xs text-ink-muted">
        OkCredit v2 · Multi-Tenant Wholesale Platform · Phase 1 Foundation
      </div>
    </div>
  );
}
