import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Edit3,
  Heart,
  ImagePlus,
  LayoutDashboard,
  MessageSquarePlus,
  PlaySquare,
  Send,
  Users,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  db,
  formatCount,
  formatTimeAgo,
  GENERATED_ASSETS,
} from '../lib/firebase';
import {
  createCommunityPost,
  likeCommunityPost,
  toggleChannelSubscription,
  toggleSubscriptionBell,
  updateUserPublicProfile,
} from '../lib/firestoreApi';
import { uploadThumbnailBlob } from '../lib/uploadClient';
import {
  CommunityPost,
  PlaylistItem,
  SubscriptionItem,
  UserPublic,
  VideoItem,
} from '../types';
import { VideoCard } from './VideoCard';

interface ChannelViewProps {
  channelId: string;
  currentUser: UserPublic | null;
  allVideos: VideoItem[];
  onSelectVideo: (video: VideoItem) => void;
  onSelectShort: (shortId: string) => void;
  onOpenStudio: () => void;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

type ChannelTab = 'videos' | 'shorts' | 'playlists' | 'community';

export const ChannelView: React.FC<ChannelViewProps> = ({
  channelId,
  currentUser,
  allVideos,
  onSelectVideo,
  onSelectShort,
  onOpenStudio,
  onRequireAuth,
  onToast,
}) => {
  const [channel, setChannel] = useState<UserPublic | null>(null);
  const [tab, setTab] = useState<ChannelTab>('videos');
  const [subscription, setSubscription] = useState<SubscriptionItem | null>(null);
  const [playlists, setPlaylists] = useState<PlaylistItem[]>([]);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postText, setPostText] = useState('');

  // Edit Channel Drawer
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [saving, setSaving] = useState(false);

  const isOwnChannel = currentUser?.uid === channelId;

  useEffect(() => {
    const unsubChannel = onSnapshot(
      doc(db, 'users', channelId),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserPublic;
          setChannel(data);
          setEditName(data.username);
          setEditHandle(data.handle);
          setEditDesc(data.channelDescription);
        }
      },
      () => {}
    );

    const unsubPlaylists = onSnapshot(
      query(
        collection(db, 'playlists'),
        where('ownerId', '==', channelId),
        where('visibility', '==', 'public')
      ),
      (snap) => setPlaylists(snap.docs.map((d) => d.data() as PlaylistItem)),
      () => {}
    );

    const unsubPosts = onSnapshot(
      query(
        collection(db, 'communityPosts'),
        where('channelId', '==', channelId),
        orderBy('createdAt', 'desc')
      ),
      (snap) => setPosts(snap.docs.map((d) => d.data() as CommunityPost)),
      () => {}
    );

    let unsubSub = () => {};
    if (currentUser && !isOwnChannel) {
      unsubSub = onSnapshot(
        doc(db, 'subscriptions', `${currentUser.uid}_${channelId}`),
        (snap) => setSubscription(snap.exists() ? (snap.data() as SubscriptionItem) : null),
        () => {}
      );
    }

    return () => {
      unsubChannel();
      unsubPlaylists();
      unsubPosts();
      unsubSub();
    };
  }, [channelId, currentUser, isOwnChannel]);

  const channelVideos = allVideos.filter((v) => v.ownerId === channelId && v.type === 'video');
  const channelShorts = allVideos.filter((v) => v.ownerId === channelId && v.type === 'short');

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !isOwnChannel) return;
    setSaving(true);
    try {
      await updateUserPublicProfile(currentUser.uid, {
        username: editName.trim().slice(0, 60),
        handle: editHandle.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 40),
        channelDescription: editDesc.trim().slice(0, 2000),
        isChannelCreated: true,
      });
      setEditing(false);
      onToast('Channel updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save channel.');
    } finally {
      setSaving(false);
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser || !isOwnChannel) return;
    try {
      const url = await uploadThumbnailBlob(file);
      await updateUserPublicProfile(currentUser.uid, { channelBanner: url });
      onToast('Channel banner updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to upload banner.');
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser || !isOwnChannel) return;
    try {
      const url = await uploadThumbnailBlob(file);
      await updateUserPublicProfile(currentUser.uid, { photoURL: url });
      onToast('Channel logo updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to upload logo.');
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !isOwnChannel || !postText.trim()) return;
    try {
      await createCommunityPost(currentUser, postText.trim());
      setPostText('');
      onToast('Community post published');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to post.');
    }
  };

  if (!channel) {
    return (
      <div className="max-w-5xl mx-auto py-12 text-center text-sm text-zinc-500">
        Loading channel profile...
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Banner */}
      <div className="relative h-40 sm:h-56 rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
        <img
          src={channel.channelBanner || GENERATED_ASSETS.defaultBanner}
          alt={`${channel.username} banner`}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        {isOwnChannel && (
          <label className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/70 text-white text-xs font-medium cursor-pointer hover:bg-black/85 backdrop-blur-md">
            <ImagePlus className="w-3.5 h-3.5" />
            Change Banner
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleBannerUpload} className="hidden" />
          </label>
        )}
      </div>

      {/* Header Profile Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-1">
        <div className="flex items-start sm:items-center gap-4">
          <div className="relative w-20 h-20 rounded-full overflow-hidden border-2 border-white dark:border-zinc-900 bg-zinc-800 shrink-0">
            <img
              src={channel.photoURL || GENERATED_ASSETS.defaultAvatar}
              alt={channel.username}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            {isOwnChannel && (
              <label
                title="Update channel logo"
                className="absolute inset-0 bg-black/50 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center text-white cursor-pointer"
              >
                <ImagePlus className="w-5 h-5" />
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarUpload} className="hidden" />
              </label>
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl font-bold tracking-tight truncate">{channel.username}</h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              <span>@{channel.handle}</span>
              <span aria-hidden="true">·</span>
              <span>{formatCount(channel.subscriberCount)} subscribers</span>
              <span aria-hidden="true">·</span>
              <span>{channelVideos.length + channelShorts.length} uploads</span>
            </div>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl line-clamp-2">
              {channel.channelDescription}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isOwnChannel ? (
            <>
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Customize Channel
              </button>
              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 whitespace-nowrap"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                Creator Studio
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (!currentUser) return onRequireAuth();
                  const sub = await toggleChannelSubscription(currentUser, {
                    uid: channel.uid,
                    username: channel.username,
                    photoURL: channel.photoURL,
                  });
                  onToast(sub ? `Subscribed to ${channel.username}` : `Unsubscribed from ${channel.username}`);
                }}
                className={`px-5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  subscription
                    ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-white'
                    : 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                }`}
              >
                {subscription ? 'Subscribed' : 'Subscribe'}
              </button>
              {subscription && (
                <button
                  type="button"
                  onClick={() => toggleSubscriptionBell(subscription.id, !subscription.notificationsOn)}
                  className="p-2.5 rounded-xl bg-zinc-200 dark:bg-zinc-800"
                >
                  {subscription.notificationsOn ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Channel Customization Form */}
      {editing && isOwnChannel && (
        <form
          onSubmit={handleSaveChannel}
          className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-5 space-y-4"
        >
          <h2 className="text-sm font-bold">Channel Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Channel Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Channel Handle</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={40}
                value={editHandle}
                onChange={(e) => setEditHandle(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Channel Description</label>
            <textarea
              rows={3}
              maxLength={2000}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-sm resize-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="px-4 py-2 rounded-xl text-xs font-medium">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}

      {/* Channel Tabs */}
      <div className="flex items-center gap-6 border-b border-zinc-200 dark:border-zinc-800 overflow-x-auto no-scrollbar">
        {(['videos', 'shorts', 'playlists', 'community'] as ChannelTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`pb-3 text-sm font-semibold capitalize border-b-2 transition-colors whitespace-nowrap ${
              tab === t
                ? 'border-rose-600 text-zinc-900 dark:text-white'
                : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'videos' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {channelVideos.map((v) => (
            <VideoCard
              key={v.id}
              video={v}
              onSelect={onSelectVideo}
              onOpenChannel={() => {}}
            />
          ))}
          {channelVideos.length === 0 && (
            <div className="col-span-full py-12 text-center text-sm text-zinc-500">
              No videos uploaded on this channel yet.
            </div>
          )}
        </div>
      )}

      {tab === 'shorts' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {channelShorts.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectShort(s.id)}
              className="group text-left space-y-2"
            >
              <div className="aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 relative">
                {s.thumbnailUrl ? (
                  <img
                    src={s.thumbnailUrl}
                    alt={s.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-zinc-500">
                    <PlaySquare className="w-8 h-8" />
                  </div>
                )}
              </div>
              <p className="text-xs font-semibold line-clamp-2">{s.title}</p>
            </button>
          ))}
          {channelShorts.length === 0 && (
            <div className="col-span-full py-12 text-center text-sm text-zinc-500">
              No Shorts published on this channel yet.
            </div>
          )}
        </div>
      )}

      {tab === 'playlists' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {playlists.map((pl) => (
            <div
              key={pl.id}
              className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2 bg-zinc-50 dark:bg-zinc-900/40"
            >
              <h3 className="text-sm font-bold">{pl.title}</h3>
              <p className="text-xs text-zinc-500 line-clamp-2">{pl.description || 'Public playlist'}</p>
              <p className="text-xs font-mono tabular-nums text-zinc-400">{pl.videoIds.length} videos</p>
            </div>
          ))}
          {playlists.length === 0 && (
            <div className="col-span-full py-12 text-center text-sm text-zinc-500">
              No public playlists available.
            </div>
          )}
        </div>
      )}

      {tab === 'community' && (
        <div className="max-w-2xl space-y-5">
          {isOwnChannel && (
            <form
              onSubmit={handleCreatePost}
              className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3 bg-zinc-50 dark:bg-zinc-900/40"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500">
                <MessageSquarePlus className="w-4 h-4 text-rose-500" />
                Share a community update with your subscribers
              </div>
              <textarea
                rows={3}
                maxLength={2000}
                value={postText}
                onChange={(e) => setPostText(e.target.value)}
                placeholder="Post an announcement, poll topic, or behind-the-scenes note..."
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 text-sm outline-none resize-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!postText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  Publish Post
                </button>
              </div>
            </form>
          )}

          <div className="space-y-4">
            {posts.map((post) => (
              <div
                key={post.id}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3 bg-white dark:bg-zinc-900/30"
              >
                <div className="flex items-center gap-2.5">
                  <img
                    src={post.channelAvatar}
                    alt={post.channelName}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover"
                  />
                  <div>
                    <p className="text-xs font-bold">{post.channelName}</p>
                    <p className="text-[11px] text-zinc-500">{formatTimeAgo(post.createdAt)}</p>
                  </div>
                </div>
                <p className="text-sm whitespace-pre-line">{post.text}</p>
                <button
                  type="button"
                  onClick={() => likeCommunityPost(post.id, post.likesCount)}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-rose-500"
                >
                  <Heart className="w-4 h-4" />
                  <span className="tabular-nums">{post.likesCount}</span>
                </button>
              </div>
            ))}
            {posts.length === 0 && (
              <div className="py-10 text-center text-sm text-zinc-500 flex flex-col items-center gap-2">
                <Users className="w-6 h-6 text-zinc-400" />
                <span>No community posts yet.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
