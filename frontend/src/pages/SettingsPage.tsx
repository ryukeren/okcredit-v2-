import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Moon,
  ShieldAlert,
  Sun,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { ApiClientError, invitationApi, staffApi } from '../services/api';
import type { AuthUser, InvitationRecord } from '../types/auth';

const STAFF_TITLES = ['Driver', 'Picker', 'Manager', 'Supervisor', 'Accountant', 'Other'];

export function SettingsPage() {
  const { user, tenant } = useAuth();
  const { theme, setTheme } = useTheme();

  const isOwner = user?.role === 'OWNER';

  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [members, setMembers] = useState<AuthUser[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  // Create invite state
  const [inviteeName, setInviteeName] = useState('');
  const [inviteeEmail, setInviteeEmail] = useState('');
  const [inviteePhone, setInviteePhone] = useState('');
  const [staffTitle, setStaffTitle] = useState('Driver');
  const [expiresInHours, setExpiresInHours] = useState(48);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdTokenInfo, setCreatedTokenInfo] = useState<{
    name: string;
    token: string;
    url: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadOwnerTeamData = useCallback(async () => {
    if (!isOwner) return;
    setLoadingTeam(true);
    setTeamError(null);
    try {
      const [invRes, staffRes] = await Promise.all([invitationApi.list(), staffApi.list()]);
      setInvitations(invRes.invitations);
      setMembers(staffRes.members);
    } catch (err) {
      setTeamError(err instanceof ApiClientError ? err.message : 'Unable to load workspace team.');
    } finally {
      setLoadingTeam(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void loadOwnerTeamData();
  }, [loadOwnerTeamData]);

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteeName.trim()) {
      setTeamError('Invitee name is required.');
      return;
    }

    setCreatingInvite(true);
    setTeamError(null);
    try {
      const res = await invitationApi.create({
        inviteeName: inviteeName.trim(),
        inviteeEmail: inviteeEmail.trim() || undefined,
        inviteePhone: inviteePhone.trim() || undefined,
        staffTitle,
        expiresInHours,
      });

      const inviteUrl = `${window.location.origin}/accept-invite?token=${encodeURIComponent(
        res.inviteToken
      )}`;
      setCreatedTokenInfo({
        name: res.invitation.inviteeName,
        token: res.inviteToken,
        url: inviteUrl,
      });
      setCopied(false);
      setInviteeName('');
      setInviteeEmail('');
      setInviteePhone('');
      await loadOwnerTeamData();
    } catch (err) {
      setTeamError(err instanceof ApiClientError ? err.message : 'Failed to create invitation.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setTeamError(null);
    try {
      await invitationApi.revoke(id);
      await loadOwnerTeamData();
    } catch (err) {
      setTeamError(err instanceof ApiClientError ? err.message : 'Failed to revoke invitation.');
    }
  };

  const handleToggleStaff = async (member: AuthUser) => {
    setTeamError(null);
    try {
      await staffApi.updateStatus(member.id, !member.isActive);
      await loadOwnerTeamData();
    } catch (err) {
      setTeamError(err instanceof ApiClientError ? err.message : 'Failed to update staff status.');
    }
  };

  const copyInviteLink = async () => {
    if (!createdTokenInfo) return;
    try {
      await navigator.clipboard.writeText(createdTokenInfo.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (!user || !tenant) return null;

  return (
    <div className="space-y-6">
      {/* Profile & Theme Section */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="saas-card p-6">
          <h2 className="text-base font-semibold text-ink">Profile & Workspace</h2>
          <p className="mt-1 text-xs text-ink-secondary">
            Verified identity and workspace association from your server session.
          </p>
          <dl className="mt-5 divide-y divide-border text-sm">
            <div className="flex justify-between py-2.5">
              <dt className="text-ink-secondary">Full Name</dt>
              <dd className="font-medium text-ink">{user.fullName}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-ink-secondary">Username</dt>
              <dd className="font-medium text-ink">@{user.username}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-ink-secondary">Role</dt>
              <dd className="font-medium text-ink">
                {user.role} {user.staffTitle ? `· ${user.staffTitle}` : ''}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-ink-secondary">Workspace</dt>
              <dd className="font-medium text-ink">{tenant.businessName}</dd>
            </div>
          </dl>
        </section>

        <section className="saas-card p-6">
          <h2 className="text-base font-semibold text-ink">Appearance & Theme</h2>
          <p className="mt-1 text-xs text-ink-secondary">
            Theme preference persists locally across reloads.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition ${
                theme === 'light'
                  ? 'border-accent bg-accent/10 text-ink'
                  : 'border-border bg-surface-muted text-ink-secondary hover:text-ink'
              }`}
            >
              <Sun className="h-5 w-5" />
              <div>
                <div className="text-sm font-semibold">Light Mode</div>
                <div className="text-xs opacity-80">Crisp white & warm neutral</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition ${
                theme === 'dark'
                  ? 'border-accent bg-accent/10 text-ink'
                  : 'border-border bg-surface-muted text-ink-secondary hover:text-ink'
              }`}
            >
              <Moon className="h-5 w-5" />
              <div>
                <div className="text-sm font-semibold">Dark Mode</div>
                <div className="text-xs opacity-80">Deep charcoal & high contrast</div>
              </div>
            </button>
          </div>
        </section>
      </div>

      {/* Staff Invitations & Team Management (Owner Only) */}
      {!isOwner ? (
        <section className="saas-card p-6">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-warning shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-ink">Team Management</h2>
              <p className="mt-1 text-sm text-ink-secondary">
                Staff invitations and account activation controls are restricted to business owners.
              </p>
            </div>
          </div>
        </section>
      ) : (
        <section className="space-y-6">
          {teamError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{teamError}</span>
            </div>
          )}

          {/* Create Invitation Form */}
          <div className="saas-card p-6">
            <div className="flex items-center gap-2.5 mb-4">
              <UserPlus className="h-5 w-5 text-accent" />
              <div>
                <h2 className="text-base font-semibold text-ink">Invite Staff Member</h2>
                <p className="text-xs text-ink-secondary">
                  Generates a single-use, expiring token scoped strictly to {tenant.businessName}.
                </p>
              </div>
            </div>

            {createdTokenInfo && (
              <div className="mb-5 rounded-2xl border border-success/30 bg-success/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-success">
                    <KeyRound className="h-4 w-4" />
                    <span>
                      One-time invitation created for {createdTokenInfo.name} — copy now (shown once)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={copyInviteLink}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-success/40 bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:border-success"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy Invite Link'}</span>
                  </button>
                </div>
                <div className="rounded-xl bg-surface border border-border p-2.5 text-xs font-mono text-ink break-all">
                  {createdTokenInfo.url}
                </div>
              </div>
            )}

            <form onSubmit={handleCreateInvitation} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label htmlFor="inv-name" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Staff Name *
                </label>
                <input
                  id="inv-name"
                  type="text"
                  value={inviteeName}
                  onChange={(e) => setInviteeName(e.target.value)}
                  placeholder="Ravi Kumar"
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="inv-title" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Staff Title
                </label>
                <select
                  id="inv-title"
                  value={staffTitle}
                  onChange={(e) => setStaffTitle(e.target.value)}
                  className="saas-input"
                >
                  {STAFF_TITLES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-email" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Email (optional)
                </label>
                <input
                  id="inv-email"
                  type="email"
                  value={inviteeEmail}
                  onChange={(e) => setInviteeEmail(e.target.value)}
                  placeholder="ravi@company.com"
                  className="saas-input"
                />
              </div>
              <div>
                <label htmlFor="inv-hours" className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Expires (hours)
                </label>
                <input
                  id="inv-hours"
                  type="number"
                  min={1}
                  max={168}
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value) || 48)}
                  className="saas-input"
                />
              </div>
              <div className="flex items-end">
                <button type="submit" disabled={creatingInvite} className="saas-btn-primary w-full">
                  {creatingInvite ? 'Generating...' : 'Create Invite'}
                </button>
              </div>
            </form>
          </div>

          {/* Workspace Members & Invitations */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="saas-card p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-ink-muted" />
                  <h3 className="text-base font-semibold text-ink">Workspace Team ({members.length})</h3>
                </div>
                {loadingTeam && <span className="text-xs text-ink-muted">Refreshing...</span>}
              </div>

              <div className="divide-y divide-border">
                {members.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink">{m.fullName}</span>
                        <span className="rounded-full border border-border bg-surface-muted px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                          {m.role}
                        </span>
                      </div>
                      <div className="text-xs text-ink-muted truncate">
                        @{m.username} {m.staffTitle ? `· ${m.staffTitle}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          m.isActive
                            ? 'bg-success/10 text-success border border-success/30'
                            : 'bg-danger/10 text-danger border border-danger/30'
                        }`}
                      >
                        {m.isActive ? 'Active' : 'Inactive'}
                      </span>
                      {m.role === 'STAFF' && (
                        <button
                          type="button"
                          onClick={() => void handleToggleStaff(m)}
                          className="saas-btn-secondary px-2.5 py-1 text-xs"
                        >
                          {m.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="saas-card p-6">
              <h3 className="text-base font-semibold text-ink mb-4">
                Staff Invitations ({invitations.length})
              </h3>
              {invitations.length === 0 ? (
                <p className="text-sm text-ink-secondary">No invitations generated yet.</p>
              ) : (
                <div className="divide-y divide-border">
                  {invitations.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink truncate">
                          {inv.inviteeName}
                        </div>
                        <div className="text-xs text-ink-muted truncate">
                          {inv.staffTitle} · Expires {new Date(inv.expiresAt).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded-full border border-border bg-surface-muted px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                          {inv.effectiveStatus}
                        </span>
                        {inv.effectiveStatus === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(inv.id)}
                            className="saas-btn-secondary px-2.5 py-1 text-xs text-danger hover:border-danger/40"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
