import React, { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  EyeOff,
  FileWarning,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { ADMIN_EMAIL, auth, db, formatTimeAgo } from '../lib/firebase';
import {
  adminSetUserSuspended,
  adminSetVideoStatus,
  adminToggleMonetization,
  adminUpdateReportStatus,
} from '../lib/firestoreApi';
import { ReportItem, SecurityLogItem, UserPublic, VideoItem } from '../types';

interface AdminDashboardProps {
  currentUser: UserPublic | null;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

type AdminTab = 'overview' | 'users' | 'videos' | 'reports' | 'logs';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  onRequireAuth,
  onToast,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [logs, setLogs] = useState<SecurityLogItem[]>([]);

  const isAdmin =
    Boolean(auth.currentUser?.emailVerified) &&
    auth.currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  useEffect(() => {
    if (!isAdmin) return;

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(100)),
      (snap) => setUsers(snap.docs.map((d) => d.data() as UserPublic)),
      () => {}
    );
    const unsubVideos = onSnapshot(
      query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => setVideos(snap.docs.map((d) => d.data() as VideoItem)),
      () => {}
    );
    const unsubReports = onSnapshot(
      query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => setReports(snap.docs.map((d) => d.data() as ReportItem)),
      () => {}
    );
    const unsubLogs = onSnapshot(
      query(collection(db, 'securityLogs'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => setLogs(snap.docs.map((d) => d.data() as SecurityLogItem)),
      () => {}
    );

    return () => {
      unsubUsers();
      unsubVideos();
      unsubReports();
      unsubLogs();
    };
  }, [isAdmin]);

  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-xl font-bold">Admin Sign-In Required</h1>
        <p className="text-sm text-zinc-500">
          Sign in with your verified administrator account to access platform moderation, user controls, and security logs.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold"
        >
          Admin Login
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-8">
        <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
        <h1 className="text-xl font-bold">Restricted Admin Console</h1>
        <p className="text-sm text-zinc-500">
          Your account ({auth.currentUser?.email}) does not hold administrator privileges. Only the verified platform administrator ({ADMIN_EMAIL}) can access moderation controls.
        </p>
      </div>
    );
  }

  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Platform Admin Console</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Moderation, user account controls, content governance, and security audit logs
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 overflow-x-auto">
          {(['overview', 'users', 'videos', 'reports', 'logs'] as AdminTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize whitespace-nowrap ${
                tab === t ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500'
              }`}
            >
              {t}
              {t === 'reports' && openReportsCount > 0 ? ` (${openReportsCount})` : ''}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex justify-between text-xs text-zinc-500">
            <span>Registered Users</span>
            <Users className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{users.length}</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex justify-between text-xs text-zinc-500">
            <span>Total Videos & Shorts</span>
            <Video className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{videos.length}</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex justify-between text-xs text-zinc-500">
            <span>Open Reports</span>
            <FileWarning className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{openReportsCount}</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex justify-between text-xs text-zinc-500">
            <span>Security Events</span>
            <Activity className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{logs.length}</p>
        </div>
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-3">
            <h2 className="text-base font-bold">Recent Moderation Reports</h2>
            {reports.slice(0, 5).map((r) => (
              <div key={r.id} className="flex items-center justify-between text-xs py-2 border-b border-zinc-200 dark:border-zinc-800 last:border-0">
                <div>
                  <p className="font-semibold">{r.reason}</p>
                  <p className="text-zinc-500">
                    {r.targetType}: {r.targetId} · {formatTimeAgo(r.createdAt)}
                  </p>
                </div>
                <span className="capitalize font-mono">{r.status}</span>
              </div>
            ))}
            {reports.length === 0 && <p className="text-xs text-zinc-500">No reports filed.</p>}
          </div>

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-3">
            <h2 className="text-base font-bold">Recent Security Logs</h2>
            {logs.slice(0, 5).map((l) => (
              <div key={l.id} className="flex items-center justify-between text-xs py-2 border-b border-zinc-200 dark:border-zinc-800 last:border-0">
                <div className="min-w-0 pr-3">
                  <p className="font-mono font-semibold truncate">{l.action}</p>
                  <p className="text-zinc-500 truncate">{l.details}</p>
                </div>
                <span className="text-zinc-400 shrink-0">{formatTimeAgo(l.createdAt)}</span>
              </div>
            ))}
            {logs.length === 0 && <p className="text-xs text-zinc-500">No security logs recorded yet.</p>}
          </div>

          <div className="lg:col-span-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-3">
            <h2 className="text-base font-bold">Cloud Media & Mobile Client Config</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="space-y-1">
                <p className="text-zinc-500">Cloudinary Media CDN</p>
                <p className="font-mono font-semibold">Cloud: nluzsunj · Preset: view1on</p>
              </div>
              <div className="space-y-1">
                <p className="text-zinc-500">Mobile Bundle / Package ID</p>
                <p className="font-mono font-semibold">com.view1on (project: view1on)</p>
              </div>
              <div className="space-y-1">
                <p className="text-zinc-500">Attached Firebase Mobile Configs</p>
                <div className="flex flex-wrap gap-3 font-medium">
                  <a
                    href="/assets/aistudio/google-services_564a324a.json"
                    download="google-services.json"
                    className="text-rose-500 hover:underline"
                  >
                    google-services.json (Android)
                  </a>
                  <a
                    href="/assets/aistudio/GoogleService-Info.plist_b4ab9ecb.xml"
                    download="GoogleService-Info.plist"
                    className="text-rose-500 hover:underline"
                  >
                    GoogleService-Info.plist (iOS)
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                <th className="py-3 px-4">Creator</th>
                <th className="py-3 px-4">Handle</th>
                <th className="py-3 px-4 text-right">Subscribers</th>
                <th className="py-3 px-4 text-right">Views</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {users.map((u) => (
                <tr key={u.uid}>
                  <td className="py-3 px-4 font-semibold">{u.username}</td>
                  <td className="py-3 px-4 text-xs text-zinc-500">@{u.handle}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{u.subscriberCount}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{u.totalViews}</td>
                  <td className="py-3 px-4 text-xs">
                    {u.isSuspended ? (
                      <span className="text-rose-500 font-semibold">Suspended</span>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Active</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminToggleMonetization(currentUser.uid, u.uid, !u.monetizationEligible);
                        onToast(`Updated monetization for ${u.username}`);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs"
                    >
                      {u.monetizationEligible ? 'Revoke Monetization' : 'Enable Monetization'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetUserSuspended(currentUser.uid, u.uid, !u.isSuspended);
                        onToast(u.isSuspended ? `Reinstated ${u.username}` : `Suspended ${u.username}`);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                        u.isSuspended ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                      }`}
                    >
                      {u.isSuspended ? <ShieldCheck className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                      {u.isSuspended ? 'Reinstate' : 'Suspend'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'videos' && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-4">Channel</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {videos.map((v) => (
                <tr key={v.id}>
                  <td className="py-3 px-4 font-semibold max-w-xs truncate">{v.title}</td>
                  <td className="py-3 px-4 text-xs text-zinc-500">{v.channelName}</td>
                  <td className="py-3 px-4 text-xs capitalize">{v.type}</td>
                  <td className="py-3 px-4 text-xs capitalize">
                    <span className={v.status === 'removed' ? 'text-rose-500 font-semibold' : 'text-emerald-500 font-semibold'}>
                      {v.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        const nextStatus = v.status === 'active' ? 'removed' : 'active';
                        await adminSetVideoStatus(currentUser.uid, v.id, nextStatus);
                        onToast(`Video ${nextStatus}`);
                      }}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        v.status === 'active' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {v.status === 'active' ? <EyeOff className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
                      {v.status === 'active' ? 'Remove Content' : 'Restore Content'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-3">
          {reports.map((r) => (
            <div
              key={r.id}
              className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <p className="text-sm font-bold">{r.reason}</p>
                <p className="text-xs text-zinc-500">
                  Target: {r.targetType} ({r.targetId}) · Status: <span className="capitalize font-semibold">{r.status}</span>
                </p>
                {r.details && <p className="text-xs text-zinc-600 dark:text-zinc-300">{r.details}</p>}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await adminUpdateReportStatus(currentUser.uid, r.id, 'resolved');
                    onToast('Report marked resolved');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Resolve
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await adminUpdateReportStatus(currentUser.uid, r.id, 'dismissed');
                    onToast('Report dismissed');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
          {reports.length === 0 && (
            <div className="py-12 text-center text-sm text-zinc-500">No abuse or content reports pending.</div>
          )}
        </div>
      )}

      {tab === 'logs' && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 font-mono">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 whitespace-nowrap">{formatTimeAgo(l.createdAt)}</td>
                  <td className="py-2.5 px-4 font-semibold">{l.action}</td>
                  <td className="py-2.5 px-4">{l.target}</td>
                  <td className="py-2.5 px-4 uppercase">{l.severity}</td>
                  <td className="py-2.5 px-4 font-sans">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
