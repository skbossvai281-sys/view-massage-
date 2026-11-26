import React from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import { formatTimeAgo } from '../lib/firebase';
import { markAllNotificationsRead, markNotificationAsRead } from '../lib/firestoreApi';
import { NotificationItem } from '../types';

interface NotificationsPopoverProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onSelectVideoId: (videoId: string) => void;
  onSelectChannelId: (channelId: string) => void;
}

export const NotificationsPopover: React.FC<NotificationsPopoverProps> = ({
  open,
  notifications,
  onClose,
  onSelectVideoId,
  onSelectChannelId,
}) => {
  if (!open) return null;

  return (
    <div className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-12 z-50 w-[calc(100vw-1.5rem)] sm:w-96 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141418] shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-rose-500" />
          <h3 className="text-sm font-bold">Notifications</h3>
        </div>
        <div className="flex items-center gap-2">
          {notifications.some((n) => !n.isRead) && (
            <button
              type="button"
              onClick={() => markAllNotificationsRead(notifications)}
              className="inline-flex items-center gap-1 text-xs font-medium text-rose-500 hover:underline"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="max-h-96 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800">
        {notifications.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={async () => {
              if (!n.isRead) await markNotificationAsRead(n.id);
              onClose();
              if (n.videoId) onSelectVideoId(n.videoId);
              else onSelectChannelId(n.actorId);
            }}
            className={`w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900/70 transition-colors ${
              !n.isRead ? 'bg-rose-500/5' : ''
            }`}
          >
            <img
              src={n.actorAvatar}
              alt={n.actorName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover shrink-0 bg-zinc-800"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-xs leading-snug text-zinc-900 dark:text-zinc-100">{n.message}</p>
              <p className="text-[11px] text-zinc-500">{formatTimeAgo(n.createdAt)}</p>
            </div>
            {!n.isRead && <span className="w-2 h-2 rounded-full bg-rose-600 mt-1.5 shrink-0" />}
          </button>
        ))}

        {notifications.length === 0 && (
          <div className="py-12 text-center text-xs text-zinc-500">
            You're all caught up. Activity from subscribers, likes, and comments appears here.
          </div>
        )}
      </div>
    </div>
  );
};
