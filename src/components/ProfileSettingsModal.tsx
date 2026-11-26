import React, { useState } from 'react';
import { Bell, ImagePlus, LogOut, Moon, Sun, UserCheck, Wifi, X } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { updateUserPrivateSettings, updateUserPublicProfile } from '../lib/firestoreApi';
import { uploadThumbnailBlob } from '../lib/uploadClient';
import { ThemeMode, UserPrivate, UserPublic } from '../types';

interface ProfileSettingsModalProps {
  open: boolean;
  currentUser: UserPublic | null;
  privateSettings: UserPrivate | null;
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  open,
  currentUser,
  privateSettings,
  theme,
  onThemeChange,
  onClose,
  onToast,
}) => {
  const [username, setUsername] = useState(currentUser?.username || '');
  const [handle, setHandle] = useState(currentUser?.handle || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [saving, setSaving] = useState(false);

  if (!open || !currentUser) return null;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await uploadThumbnailBlob(file);
      await updateUserPublicProfile(currentUser.uid, { photoURL: url });
      onToast('Profile picture updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update avatar.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateUserPublicProfile(currentUser.uid, {
        username: (username || currentUser.username).trim().slice(0, 60),
        handle: (handle || currentUser.handle).replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 40),
        bio: bio.trim().slice(0, 500),
      });
      onToast('Profile updated');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLowNetwork = async () => {
    if (!privateSettings) return;
    const next = !privateSettings.lowNetworkMode;
    await updateUserPrivateSettings(currentUser.uid, { lowNetworkMode: next });
    onToast(next ? 'Low Network Data Saver enabled' : 'Standard streaming mode enabled');
  };

  const handleToggleNotifications = async () => {
    if (!privateSettings) return;
    const next = !privateSettings.notificationsEnabled;
    if (next && 'Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => {});
    }
    await updateUserPrivateSettings(currentUser.uid, { notificationsEnabled: next });
    onToast(next ? 'Notifications enabled' : 'Notifications paused');
  };

  const handleUnblock = async (blockedUid: string) => {
    if (!privateSettings) return;
    await updateUserPrivateSettings(currentUser.uid, {
      blockedUserIds: privateSettings.blockedUserIds.filter((id) => id !== blockedUid),
    });
    onToast('User unblocked');
  };

  const handleLogout = async () => {
    await signOut(auth);
    onClose();
    onToast('Signed out');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-6 space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Account & Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative w-16 h-16 rounded-full overflow-hidden bg-zinc-800 shrink-0">
            <img
              src={currentUser.photoURL}
              alt={currentUser.username}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <label className="absolute inset-0 bg-black/50 opacity-0 hover:opacity-100 flex items-center justify-center text-white cursor-pointer transition-opacity">
              <ImagePlus className="w-4 h-4" />
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarChange} className="hidden" />
            </label>
          </div>
          <div className="min-w-0">
            <p className="font-bold truncate">{currentUser.username}</p>
            <p className="text-xs text-zinc-500 font-mono truncate">ID: {currentUser.uid}</p>
            {privateSettings?.email && (
              <p className="text-xs text-zinc-500 truncate">{privateSettings.email}</p>
            )}
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Username</label>
            <input
              type="text"
              minLength={2}
              maxLength={60}
              value={username || currentUser.username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Handle</label>
            <input
              type="text"
              minLength={2}
              maxLength={40}
              value={handle || currentUser.handle}
              onChange={(e) => setHandle(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Bio</label>
            <textarea
              rows={2}
              maxLength={500}
              value={bio || currentUser.bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm resize-none"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </form>

        {/* Preferences */}
        <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between py-2">
            <span className="inline-flex items-center gap-2 text-sm">
              {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              Appearance Theme
            </span>
            <button
              type="button"
              onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold capitalize"
            >
              {theme} Mode
            </button>
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="inline-flex items-center gap-2 text-sm">
              <Bell className="w-4 h-4" />
              Push & Activity Notifications
            </span>
            <button
              type="button"
              onClick={handleToggleNotifications}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                privateSettings?.notificationsEnabled
                  ? 'bg-emerald-600 text-white'
                  : 'border border-zinc-200 dark:border-zinc-700'
              }`}
            >
              {privateSettings?.notificationsEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="inline-flex items-center gap-2 text-sm">
              <Wifi className="w-4 h-4" />
              Low Network Mode (Data Saver)
            </span>
            <button
              type="button"
              onClick={handleToggleLowNetwork}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                privateSettings?.lowNetworkMode
                  ? 'bg-amber-600 text-white'
                  : 'border border-zinc-200 dark:border-zinc-700'
              }`}
            >
              {privateSettings?.lowNetworkMode ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        {privateSettings && privateSettings.blockedUserIds.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <p className="text-xs font-semibold text-zinc-500">Blocked Channels</p>
            <div className="space-y-1.5">
              {privateSettings.blockedUserIds.map((uid) => (
                <div key={uid} className="flex items-center justify-between text-xs">
                  <span className="font-mono truncate">{uid}</span>
                  <button
                    type="button"
                    onClick={() => handleUnblock(uid)}
                    className="inline-flex items-center gap-1 text-rose-500 hover:underline"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-rose-600 hover:bg-rose-500/10"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </div>
    </div>
  );
};
