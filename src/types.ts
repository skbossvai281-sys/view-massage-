export type ThemeMode = 'dark' | 'light';

export type ActiveView =
  | 'home'
  | 'trending'
  | 'shorts'
  | 'subscriptions'
  | 'watch'
  | 'channel'
  | 'library'
  | 'playlists'
  | 'studio'
  | 'admin'
  | 'search';

export interface UserPublic {
  uid: string;
  username: string;
  handle: string;
  photoURL: string;
  bio: string;
  channelBanner: string;
  channelDescription: string;
  subscriberCount: number;
  totalViews: number;
  isChannelCreated: boolean;
  isSuspended: boolean;
  monetizationEligible: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivate {
  uid: string;
  email: string;
  themePreference: ThemeMode;
  notificationsEnabled: boolean;
  lowNetworkMode: boolean;
  blockedUserIds: string[];
  searchHistory: string[];
  updatedAt?: unknown;
}

export interface VideoItem {
  id: string;
  ownerId: string;
  channelName: string;
  channelAvatar: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  type: 'video' | 'short';
  visibility: 'public' | 'unlisted' | 'private';
  status: 'active' | 'removed';
  videoUrl: string;
  thumbnailUrl: string;
  subtitleVtt: string;
  musicInfo: string;
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  qualityLabels: string[];
  viewsCount: number;
  likesCount: number;
  dislikesCount: number;
  commentsCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoReaction {
  userId: string;
  videoId: string;
  type: 'like' | 'dislike';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommentItem {
  id: string;
  videoId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  parentCommentId: string;
  text: string;
  likesCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionItem {
  id: string;
  subscriberId: string;
  channelId: string;
  channelName: string;
  channelAvatar: string;
  notificationsOn: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlaylistItem {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  visibility: 'public' | 'private';
  systemType: 'custom' | 'watch_later' | 'favorites';
  videoIds: string[];
  thumbnailUrl: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WatchHistoryItem {
  id: string;
  userId: string;
  videoId: string;
  videoTitle: string;
  thumbnailUrl: string;
  channelName: string;
  durationSec: number;
  progressSec: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorAvatar: string;
  type: 'subscribe' | 'comment' | 'reply' | 'like' | 'upload';
  videoId: string;
  message: string;
  isRead: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityPost {
  id: string;
  channelId: string;
  channelName: string;
  channelAvatar: string;
  text: string;
  imageUrl: string;
  likesCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  targetType: 'video' | 'comment' | 'user';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SecurityLogItem {
  id: string;
  actorId: string;
  action: string;
  target: string;
  severity: 'info' | 'warning' | 'critical';
  details: string;
  createdAt?: unknown;
}

export interface PendingUploadRecord {
  uploadId: string;
  fileFingerprint: string;
  fileName: string;
  totalSize: number;
  totalChunks: number;
  title: string;
  createdAt: number;
}
