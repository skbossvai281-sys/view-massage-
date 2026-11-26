import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Clock,
  Edit2,
  Eye,
  MessageSquare,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { formatCount, formatDuration, formatTimeAgo, GENERATED_ASSETS } from '../lib/firebase';
import {
  deleteComment,
  deleteVideoDoc,
  fetchChannelCommentsForCreator,
  updateVideoMetadata,
} from '../lib/firestoreApi';
import { CommentItem, UserPublic, VideoItem } from '../types';

interface StudioViewProps {
  currentUser: UserPublic | null;
  myVideos: VideoItem[];
  onUploadClick: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

export const StudioView: React.FC<StudioViewProps> = ({
  currentUser,
  myVideos,
  onUploadClick,
  onSelectVideo,
  onRequireAuth,
  onToast,
}) => {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editVisibility, setEditVisibility] = useState<'public' | 'unlisted' | 'private'>('public');

  useEffect(() => {
    if (!currentUser || myVideos.length === 0) {
      setComments([]);
      return;
    }
    fetchChannelCommentsForCreator(myVideos.map((v) => v.id)).then(setComments);
  }, [currentUser, myVideos]);

  const analytics = useMemo(() => {
    const totalViews = myVideos.reduce((acc, v) => acc + (v.viewsCount || 0), 0);
    const totalLikes = myVideos.reduce((acc, v) => acc + (v.likesCount || 0), 0);
    const totalComments = myVideos.reduce((acc, v) => acc + (v.commentsCount || 0), 0);
    const estWatchMinutes = Math.round(
      myVideos.reduce((acc, v) => acc + (v.viewsCount || 0) * Math.max(10, v.durationSec * 0.65), 0) / 60
    );
    const engagementRate = totalViews > 0 ? (((totalLikes + totalComments) / totalViews) * 100).toFixed(1) : '0.0';
    return { totalViews, totalLikes, totalComments, estWatchMinutes, engagementRate };
  }, [myVideos]);

  if (!currentUser) {
    return (
      <div className="max-w-3xl mx-auto py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold">Creator Studio</h1>
        <p className="text-sm text-zinc-500">Sign in to view your channel analytics, video performance, and monetization progress.</p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold"
        >
          Sign In to Studio
        </button>
      </div>
    );
  }

  const viewsGoalPct = Math.min(100, Math.round(((currentUser.totalViews || analytics.totalViews) / 1000) * 100));
  const subsGoalPct = Math.min(100, Math.round(((currentUser.subscriberCount || 0) / 100) * 100));

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      {/* Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Creator Studio</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Real-time analytics, upload management, and audience engagement for {currentUser.username}
          </p>
        </div>
        <button
          type="button"
          onClick={onUploadClick}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Upload Video
        </button>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1 bg-white dark:bg-zinc-900/40">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Total Views</span>
            <Eye className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{formatCount(analytics.totalViews)}</p>
        </div>

        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1 bg-white dark:bg-zinc-900/40">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Subscribers</span>
            <Users className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{formatCount(currentUser.subscriberCount)}</p>
        </div>

        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1 bg-white dark:bg-zinc-900/40">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Watch Time (min)</span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{formatCount(analytics.estWatchMinutes)}</p>
        </div>

        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-1 bg-white dark:bg-zinc-900/40">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Engagement Rate</span>
            <BarChart3 className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">{analytics.engagementRate}%</p>
        </div>
      </div>

      {/* Monetization Eligibility & Audience Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4 bg-white dark:bg-zinc-900/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-rose-500" />
              <h2 className="text-base font-bold">Monetization Eligibility</h2>
            </div>
            <span className="text-xs font-semibold text-zinc-500">
              {currentUser.monetizationEligible ? 'Eligible' : 'In Progress'}
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span>1,000 Lifetime Views Milestone</span>
                <span className="font-mono tabular-nums">{currentUser.totalViews || analytics.totalViews} / 1,000</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                <div className="h-full bg-rose-600" style={{ width: `${viewsGoalPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span>100 Channel Subscribers Milestone</span>
                <span className="font-mono tabular-nums">{currentUser.subscriberCount} / 100</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: `${subsGoalPct}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden relative bg-zinc-950 text-white min-h-[180px] flex items-end p-5">
          <img
            src={GENERATED_ASSETS.studioHero}
            alt="Creator workspace"
            className="absolute inset-0 w-full h-full object-cover opacity-45"
          />
          <div className="relative z-10 space-y-1">
            <p className="text-xs text-zinc-300">Audience Breakdown</p>
            <p className="text-lg font-bold tabular-nums">
              {myVideos.filter((v) => v.type === 'video').length} Videos · {myVideos.filter((v) => v.type === 'short').length} Shorts
            </p>
            <p className="text-xs text-zinc-300 tabular-nums">
              {analytics.totalLikes} likes and {analytics.totalComments} comments across all uploads
            </p>
          </div>
        </div>
      </div>

      {/* Upload & Video Performance Management Table */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900/30">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <h2 className="text-base font-bold">Content Performance</h2>
          <span className="text-xs text-zinc-500 tabular-nums">{myVideos.length} items</span>
        </div>

        {myVideos.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            You haven't uploaded any videos yet. Click "Upload Video" to publish your first piece.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                  <th className="py-3 px-4 font-medium">Video</th>
                  <th className="py-3 px-4 font-medium">Format</th>
                  <th className="py-3 px-4 font-medium">Visibility</th>
                  <th className="py-3 px-4 font-medium text-right">Views</th>
                  <th className="py-3 px-4 font-medium text-right">Likes</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {myVideos.map((v) => (
                  <tr key={v.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onSelectVideo(v)}
                        className="flex items-center gap-3 text-left group"
                      >
                        <div className="w-20 aspect-video rounded-lg overflow-hidden bg-zinc-800 shrink-0">
                          {v.thumbnailUrl && (
                            <img src={v.thumbnailUrl} alt={v.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold line-clamp-1 group-hover:text-rose-500">{v.title}</p>
                          <p className="text-xs text-zinc-500 font-mono tabular-nums">
                            {formatDuration(v.durationSec)} · {formatTimeAgo(v.createdAt)}
                          </p>
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize">{v.type}</td>
                    <td className="py-3 px-4 text-xs capitalize">{v.visibility}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{v.viewsCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{v.likesCount}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingVideo(v);
                            setEditTitle(v.title);
                            setEditVisibility(v.visibility);
                          }}
                          aria-label="Edit video"
                          className="p-2 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteVideoDoc(v.id);
                            onToast('Video deleted');
                          }}
                          aria-label="Delete video"
                          className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Comments Management */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4 bg-white dark:bg-zinc-900/30">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-rose-500" />
          <h2 className="text-base font-bold">Comment Management</h2>
        </div>
        <div className="space-y-3">
          {comments.slice(0, 15).map((c) => (
            <div key={c.id} className="flex items-start justify-between gap-3 py-2 border-b border-zinc-200 dark:border-zinc-800 last:border-0">
              <div className="min-w-0">
                <p className="text-xs font-semibold">
                  {c.authorName} <span className="text-zinc-500 font-normal">· {formatTimeAgo(c.createdAt)}</span>
                </p>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 mt-0.5 break-words">{c.text}</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await deleteComment(c.videoId, c.id);
                  setComments((prev) => prev.filter((item) => item.id !== c.id));
                  onToast('Comment removed');
                }}
                aria-label="Remove comment"
                className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          {comments.length === 0 && (
            <p className="text-xs text-zinc-500">No comments received on your videos yet.</p>
          )}
        </div>
      </div>

      {/* Edit Video Metadata Modal */}
      {editingVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await updateVideoMetadata(editingVideo.id, {
                title: editTitle.trim(),
                visibility: editVisibility,
              });
              setEditingVideo(null);
              onToast('Video updated');
            }}
            className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4"
          >
            <h3 className="text-base font-bold">Edit Video</h3>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Title</label>
              <input
                type="text"
                required
                maxLength={150}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Visibility</label>
              <select
                value={editVisibility}
                onChange={(e) => setEditVisibility(e.target.value as 'public' | 'unlisted' | 'private')}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingVideo(null)} className="px-4 py-2 rounded-xl text-xs">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
