import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Clock,
  Download,
  Edit2,
  FolderPlus,
  Heart,
  History,
  ListVideo,
  Lock,
  Plus,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { collectionGroup, getDocs, query, where } from 'firebase/firestore';
import { db, formatDuration, formatTimeAgo } from '../lib/firebase';
import {
  createCustomPlaylist,
  deleteCustomPlaylist,
  removeWatchHistoryItem,
  toggleVideoInPlaylist,
  updatePlaylistDetails,
} from '../lib/firestoreApi';
import { PlaylistItem, UserPublic, VideoItem, WatchHistoryItem } from '../types';
import { VideoCard } from './VideoCard';

interface LibraryAndPlaylistsViewProps {
  mode: 'library' | 'playlists';
  currentUser: UserPublic | null;
  allVideos: VideoItem[];
  playlists: PlaylistItem[];
  watchHistory: WatchHistoryItem[];
  onSelectVideo: (video: VideoItem) => void;
  onOpenChannel: (channelId: string) => void;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

type LibraryTab = 'history' | 'liked' | 'saved' | 'uploads' | 'downloads';

export const LibraryAndPlaylistsView: React.FC<LibraryAndPlaylistsViewProps> = ({
  mode,
  currentUser,
  allVideos,
  playlists,
  watchHistory,
  onSelectVideo,
  onOpenChannel,
  onRequireAuth,
  onToast,
}) => {
  const [libTab, setLibTab] = useState<LibraryTab>('history');
  const [likedVideoIds, setLikedVideoIds] = useState<string[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistItem | null>(null);

  // Create / Edit playlist modal state
  const [showCreate, setShowCreate] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<PlaylistItem | null>(null);
  const [plTitle, setPlTitle] = useState('');
  const [plDesc, setPlDesc] = useState('');
  const [plVis, setPlVis] = useState<'public' | 'private'>('private');

  useEffect(() => {
    if (!currentUser) {
      setLikedVideoIds([]);
      return;
    }
    // Query user's likes across videos
    getDocs(
      query(
        collectionGroup(db, 'reactions'),
        where('userId', '==', currentUser.uid),
        where('type', '==', 'like')
      )
    )
      .then((snap) => {
        setLikedVideoIds(snap.docs.map((d) => d.data().videoId as string));
      })
      .catch(() => {
        // Fallback: empty if index/permission absent
        setLikedVideoIds([]);
      });
  }, [currentUser]);

  if (!currentUser) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <ListVideo className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-xl font-bold">{mode === 'playlists' ? 'Your Playlists' : 'Your Library'}</h1>
        <p className="text-sm text-zinc-500">
          Sign in to access Watch History, Liked Videos, Watch Later, Favorites, and custom playlists.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold"
        >
          Sign In
        </button>
      </div>
    );
  }

  const videoMap = new Map(allVideos.map((v) => [v.id, v]));
  const likedVideos = likedVideoIds.map((id) => videoMap.get(id)).filter((v): v is VideoItem => Boolean(v));
  const myUploads = allVideos.filter((v) => v.ownerId === currentUser.uid);
  const watchLater = playlists.find((p) => p.systemType === 'watch_later');
  const favorites = playlists.find((p) => p.systemType === 'favorites');
  const savedVideoIds = Array.from(
    new Set([...(watchLater?.videoIds || []), ...(favorites?.videoIds || [])])
  );
  const savedVideos = savedVideoIds.map((id) => videoMap.get(id)).filter((v): v is VideoItem => Boolean(v));
  const downloadableVideos = allVideos.filter((v) => v.visibility === 'public' && v.status === 'active');

  const handleSavePlaylistForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plTitle.trim()) return;
    if (editingPlaylist) {
      await updatePlaylistDetails(editingPlaylist.id, {
        title: plTitle.trim(),
        description: plDesc.trim(),
        visibility: plVis,
      });
      setEditingPlaylist(null);
      onToast('Playlist updated');
    } else {
      await createCustomPlaylist(currentUser.uid, plTitle.trim(), plDesc.trim(), plVis);
      setShowCreate(false);
      onToast('Playlist created');
    }
    setPlTitle('');
    setPlDesc('');
  };

  if (mode === 'playlists') {
    const activePl = selectedPlaylist ? playlists.find((p) => p.id === selectedPlaylist.id) || null : null;

    return (
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Playlists</h1>
            <p className="text-sm text-zinc-500">Watch Later, Favorites, and your custom collections</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingPlaylist(null);
              setPlTitle('');
              setPlDesc('');
              setPlVis('private');
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500"
          >
            <FolderPlus className="w-4 h-4" />
            New Playlist
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {playlists.map((pl) => (
            <div
              key={pl.id}
              className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3 bg-white dark:bg-zinc-900/40"
            >
              <button
                type="button"
                onClick={() => setSelectedPlaylist(pl)}
                className="w-full text-left space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                    {pl.systemType === 'watch_later' && <Clock className="w-4 h-4 text-rose-500" />}
                    {pl.systemType === 'favorites' && <Heart className="w-4 h-4 text-rose-500" />}
                    {pl.systemType === 'custom' && <ListVideo className="w-4 h-4 text-rose-500" />}
                    {pl.title}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 capitalize">
                    {pl.visibility === 'private' ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {pl.visibility}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 line-clamp-2">{pl.description || 'No description'}</p>
                <p className="text-xs font-mono tabular-nums text-zinc-400">{pl.videoIds.length} videos</p>
              </button>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlaylist(pl);
                    setPlTitle(pl.title);
                    setPlDesc(pl.description);
                    setPlVis(pl.visibility);
                    setShowCreate(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit
                </button>
                {pl.systemType === 'custom' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteCustomPlaylist(pl.id);
                      if (selectedPlaylist?.id === pl.id) setSelectedPlaylist(null);
                      onToast('Playlist deleted');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Selected Playlist Videos Drawer */}
        {activePl && (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4 bg-zinc-50 dark:bg-zinc-900/30">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{activePl.title} — Videos</h2>
              <button
                type="button"
                onClick={() => setSelectedPlaylist(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {activePl.videoIds.map((vid) => {
                const v = videoMap.get(vid);
                if (!v) return null;
                return (
                  <div key={vid} className="space-y-2">
                    <VideoCard video={v} onSelect={onSelectVideo} onOpenChannel={onOpenChannel} />
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleVideoInPlaylist(activePl, v);
                        onToast(`Removed from ${activePl.title}`);
                      }}
                      className="text-xs text-rose-500 hover:underline"
                    >
                      Remove from playlist
                    </button>
                  </div>
                );
              })}
              {activePl.videoIds.length === 0 && (
                <p className="col-span-full text-sm text-zinc-500 py-6 text-center">
                  This playlist has no videos yet. Use the "Save" button on any video to add it here.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Create/Edit Playlist Modal */}
        {showCreate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <form
              onSubmit={handleSavePlaylistForm}
              className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4"
            >
              <h3 className="text-base font-bold">{editingPlaylist ? 'Edit Playlist' : 'Create Playlist'}</h3>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Title</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={plTitle}
                  onChange={(e) => setPlTitle(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Description</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={plDesc}
                  onChange={(e) => setPlDesc(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm resize-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Visibility</label>
                <select
                  value={plVis}
                  onChange={(e) => setPlVis(e.target.value as 'public' | 'private')}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="private">Private</option>
                  <option value="public">Public</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl text-xs">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold">
                  {editingPlaylist ? 'Save' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Library</h1>
        <p className="text-sm text-zinc-500">Watch history, liked videos, saved collections, and your uploads</p>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: 'history', label: 'Watch History', icon: History },
            { id: 'liked', label: 'Liked Videos', icon: Heart },
            { id: 'saved', label: 'Saved & Watch Later', icon: Bookmark },
            { id: 'uploads', label: 'My Uploads', icon: Upload },
            { id: 'downloads', label: 'Downloads', icon: Download },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setLibTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                libTab === item.id
                  ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                  : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {libTab === 'history' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {watchHistory.map((h) => {
            const v = videoMap.get(h.videoId);
            return (
              <div
                key={h.id}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-3 space-y-2 bg-white dark:bg-zinc-900/30"
              >
                {v ? (
                  <VideoCard
                    video={v}
                    progressSec={h.progressSec}
                    onSelect={onSelectVideo}
                    onOpenChannel={onOpenChannel}
                  />
                ) : (
                  <div className="text-xs text-zinc-500">
                    <p className="font-semibold text-zinc-900 dark:text-zinc-100">{h.videoTitle}</p>
                    <p>{h.channelName} · Watched {formatDuration(h.progressSec)}</p>
                  </div>
                )}
                <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-1">
                  <span>{formatTimeAgo(h.updatedAt)}</span>
                  <button
                    type="button"
                    onClick={() => removeWatchHistoryItem(h.id)}
                    className="text-rose-500 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
          {watchHistory.length === 0 && (
            <p className="col-span-full py-12 text-center text-sm text-zinc-500">No watch history recorded yet.</p>
          )}
        </div>
      )}

      {libTab === 'liked' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {likedVideos.map((v) => (
            <VideoCard key={v.id} video={v} onSelect={onSelectVideo} onOpenChannel={onOpenChannel} />
          ))}
          {likedVideos.length === 0 && (
            <p className="col-span-full py-12 text-center text-sm text-zinc-500">Videos you like will appear here.</p>
          )}
        </div>
      )}

      {libTab === 'saved' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {savedVideos.map((v) => (
            <VideoCard key={v.id} video={v} onSelect={onSelectVideo} onOpenChannel={onOpenChannel} />
          ))}
          {savedVideos.length === 0 && (
            <p className="col-span-full py-12 text-center text-sm text-zinc-500">
              Save videos to Watch Later or Favorites to view them here.
            </p>
          )}
        </div>
      )}

      {libTab === 'uploads' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {myUploads.map((v) => (
            <VideoCard key={v.id} video={v} onSelect={onSelectVideo} onOpenChannel={onOpenChannel} />
          ))}
          {myUploads.length === 0 && (
            <p className="col-span-full py-12 text-center text-sm text-zinc-500">You have not uploaded any videos yet.</p>
          )}
        </div>
      )}

      {libTab === 'downloads' && (
        <div className="space-y-4">
          <p className="text-xs text-zinc-500">
            Public creator-authorized videos available for local browser download.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {downloadableVideos.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{v.title}</p>
                  <p className="text-xs text-zinc-500">{v.channelName}</p>
                </div>
                <a
                  href={v.videoUrl}
                  download={`${v.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.mp4`}
                  onClick={() => onToast('Download started')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-semibold shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save
                </a>
              </div>
            ))}
            {downloadableVideos.length === 0 && (
              <p className="col-span-full py-8 text-center text-sm text-zinc-500">No public videos available for download.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
