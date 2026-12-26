import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Building2 } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAuth } from '../contexts/AuthContext';
import { ApiClientError } from '../services/api';

export function RegisterOwnerPage() {
  const { registerOwner } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || !businessName.trim() || !username.trim()) {
      setError('Full name, business name, and username are required.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await registerOwner({
        fullName: fullName.trim(),
        businessName: businessName.trim(),
        username: username.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        password,
        confirmPassword,
      });
      navigate('/overview', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Registration failed. Please check your inputs and try again.');
      }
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
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-ink">Create Owner Workspace</h1>
              <p className="mt-1 text-xs text-ink-secondary">
                Registers an isolated multi-tenant business workspace and your owner login.
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3 text-xs text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-fullname" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Full Name *
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="reg-business" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Business Name *
                </label>
                <input
                  id="reg-business"
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Sharma Wholesale Mart"
                  className="saas-input"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-username" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Username *
                </label>
                <input
                  id="reg-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="aarav.sharma"
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Email (optional)
                </label>
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="aarav@company.com"
                  className="saas-input"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-phone" className="block text-xs font-medium text-ink-secondary mb-1.5">
                Phone (optional)
              </label>
              <input
                id="reg-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 9876543210"
                className="saas-input"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-pass" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Password * (min 8)
                </label>
                <input
                  id="reg-pass"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 chars"
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="reg-confirm" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Confirm Password *
                </label>
                <input
                  id="reg-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="saas-input"
                />
              </div>
            </div>

            <button type="submit" disabled={submitting} className="saas-btn-primary w-full mt-2">
              <span>{submitting ? 'Creating Workspace...' : 'Create Owner Account'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 border-t border-border pt-5 text-center text-xs text-ink-secondary">
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-accent hover:underline">
              Sign in here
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
