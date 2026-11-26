import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  GENERATED_ASSETS,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  CommentItem,
  CommunityPost,
  NotificationItem,
  PlaylistItem,
  ReportItem,
  SecurityLogItem,
  SubscriptionItem,
  ThemeMode,
  UserPrivate,
  UserPublic,
  VideoItem,
  WatchHistoryItem,
} from '../types';

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeHandle(name: string, uid: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 24);
  if (cleaned.length >= 2) return `${cleaned}_${uid.slice(0, 4)}`;
  return `creator_${uid.slice(0, 8)}`;
}

export async function ensureUserProfile(user: User): Promise<{
  profile: UserPublic;
  privateData: UserPrivate;
}> {
  if (!user.emailVerified) {
    throw new Error('Email verification required before initializing profile.');
  }

  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'account');

  let profileSnap;
  try {
    profileSnap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
  }

  let profile: UserPublic;
  if (!profileSnap.exists()) {
    const rawName = (user.displayName || user.email?.split('@')[0] || 'Creator').trim();
    const safeName = rawName.length >= 2 ? rawName.slice(0, 60) : 'Creator';
    const newProfile: UserPublic = {
      uid: user.uid,
      username: safeName,
      handle: sanitizeHandle(safeName, user.uid),
      photoURL: (user.photoURL || GENERATED_ASSETS.defaultAvatar).slice(0, 1000),
      bio: 'Sharing stories and videos on Verve.',
      channelBanner: GENERATED_ASSETS.defaultBanner,
      channelDescription: `Welcome to ${safeName}'s official channel on Verve.`,
      subscriberCount: 0,
      totalViews: 0,
      isChannelCreated: true,
      isSuspended: false,
      monetizationEligible: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(userRef, newProfile);
      profile = newProfile;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
    }
  } else {
    profile = profileSnap.data() as UserPublic;
  }

  let privateSnap;
  try {
    privateSnap = await getDoc(privateRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/account`);
  }

  let privateData: UserPrivate;
  if (!privateSnap.exists()) {
    const newPrivate: UserPrivate = {
      uid: user.uid,
      email: (user.email || `${user.uid}@verve.local`).slice(0, 254),
      themePreference: 'dark',
      notificationsEnabled: true,
      lowNetworkMode: false,
      blockedUserIds: [],
      searchHistory: [],
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(privateRef, newPrivate);
      privateData = newPrivate;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/private/account`);
    }
  } else {
    privateData = privateSnap.data() as UserPrivate;
  }

  // Ensure default Watch Later and Favorites playlists exist
  await ensureSystemPlaylist(user.uid, `wl_${user.uid}`, 'Watch Later', 'watch_later');
  await ensureSystemPlaylist(user.uid, `fav_${user.uid}`, 'Favorites', 'favorites');

  return { profile, privateData };
}

async function ensureSystemPlaylist(
  uid: string,
  playlistId: string,
  title: string,
  systemType: 'watch_later' | 'favorites'
) {
  const ref = doc(db, 'playlists', playlistId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: playlistId,
        ownerId: uid,
        title,
        description: `Your ${title} collection`,
        visibility: 'private',
        systemType,
        videoIds: [],
        thumbnailUrl: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `playlists/${playlistId}`);
  }
}

export async function updateUserPublicProfile(
  uid: string,
  patch: Partial<
    Pick<
      UserPublic,
      'username' | 'handle' | 'photoURL' | 'bio' | 'channelBanner' | 'channelDescription' | 'isChannelCreated'
    >
  >
) {
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserPrivateSettings(
  uid: string,
  patch: Partial<
    Pick<UserPrivate, 'themePreference' | 'notificationsEnabled' | 'lowNetworkMode' | 'blockedUserIds' | 'searchHistory'>
  >
) {
  const ref = doc(db, 'users', uid, 'private', 'account');
  try {
    await updateDoc(ref, {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/private/account`);
  }
}

export async function saveSearchHistoryTerm(uid: string, currentHistory: string[], term: string): Promise<string[]> {
  const trimmed = term.trim().slice(0, 60);
  if (!trimmed) return currentHistory;
  const next = [trimmed, ...currentHistory.filter((t) => t.toLowerCase() !== trimmed.toLowerCase())].slice(0, 20);
  await updateUserPrivateSettings(uid, { searchHistory: next });
  return next;
}

export async function publishVideoToFirestore(
  owner: UserPublic,
  payload: {
    id: string;
    title: string;
    description: string;
    category: string;
    tags: string[];
    type: 'video' | 'short';
    visibility: 'public' | 'unlisted' | 'private';
    videoUrl: string;
    thumbnailUrl: string;
    subtitleVtt: string;
    musicInfo: string;
    durationSec: number;
    trimStartSec: number;
    trimEndSec: number;
  }
): Promise<VideoItem> {
  const videoId = payload.id;
  const videoDoc: VideoItem = {
    id: videoId,
    ownerId: owner.uid,
    channelName: owner.username.slice(0, 80),
    channelAvatar: owner.photoURL.slice(0, 1000),
    title: payload.title.trim().slice(0, 150),
    description: payload.description.trim().slice(0, 5000),
    category: payload.category.slice(0, 40),
    tags: payload.tags.slice(0, 10).map((t) => t.trim().slice(0, 32)).filter(Boolean),
    type: payload.type,
    visibility: payload.visibility,
    status: 'active',
    videoUrl: payload.videoUrl.slice(0, 1000),
    thumbnailUrl: payload.thumbnailUrl.slice(0, 1000),
    subtitleVtt: payload.subtitleVtt.slice(0, 20000),
    musicInfo: payload.musicInfo.trim().slice(0, 160),
    durationSec: Math.max(0, Math.round(payload.durationSec)),
    trimStartSec: Math.max(0, Math.round(payload.trimStartSec)),
    trimEndSec: Math.max(0, Math.round(payload.trimEndSec)),
    qualityLabels: ['Auto', '1080p', '720p', '480p'],
    viewsCount: 0,
    likesCount: 0,
    dislikesCount: 0,
    commentsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'videos', videoId), videoDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `videos/${videoId}`);
  }

  // Notify subscribers if video is public
  if (payload.visibility === 'public') {
    try {
      const subsSnap = await getDocs(
        query(
          collection(db, 'subscriptions'),
          where('channelId', '==', owner.uid),
          where('notificationsOn', '==', true),
          limit(50)
        )
      );
      await Promise.all(
        subsSnap.docs.map((s) => {
          const sub = s.data() as SubscriptionItem;
          if (sub.subscriberId === owner.uid) return Promise.resolve();
          return createNotification({
            recipientId: sub.subscriberId,
            actorId: owner.uid,
            actorName: owner.username,
            actorAvatar: owner.photoURL,
            type: 'upload',
            videoId,
            message: `${owner.username} uploaded: ${videoDoc.title}`,
          });
        })
      );
    } catch {
      // Non-blocking subscriber notifications
    }
  }

  return videoDoc;
}

export async function updateVideoMetadata(
  videoId: string,
  patch: Partial<
    Pick<
      VideoItem,
      'title' | 'description' | 'category' | 'tags' | 'visibility' | 'thumbnailUrl' | 'subtitleVtt' | 'musicInfo'
    >
  >
) {
  try {
    await updateDoc(doc(db, 'videos', videoId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `videos/${videoId}`);
  }
}

export async function deleteVideoDoc(videoId: string) {
  try {
    await deleteDoc(doc(db, 'videos', videoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `videos/${videoId}`);
  }
}

export async function recordVideoViewAndHistory(
  video: VideoItem,
  viewerUid: string | null,
  progressSec = 0,
  incrementView = true
) {
  if (incrementView && viewerUid) {
    try {
      await runTransaction(db, async (tx) => {
        const vRef = doc(db, 'videos', video.id);
        const ownerRef = doc(db, 'users', video.ownerId);
        const vSnap = await tx.get(vRef);
        const oSnap = await tx.get(ownerRef);
        if (vSnap.exists() && vSnap.data().status === 'active') {
          tx.update(vRef, {
            viewsCount: (vSnap.data().viewsCount || 0) + 1,
            updatedAt: serverTimestamp(),
          });
        }
        if (oSnap.exists()) {
          const nextTotalViews = (oSnap.data().totalViews || 0) + 1;
          tx.update(ownerRef, {
            totalViews: nextTotalViews,
            monetizationEligible: oSnap.data().monetizationEligible || nextTotalViews >= 1000,
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch {
      // Ignore concurrent view counter conflicts
    }
  }

  if (viewerUid) {
    const historyId = `${viewerUid}_${video.id}`;
    const hRef = doc(db, 'watchHistory', historyId);
    try {
      const snap = await getDoc(hRef);
      if (!snap.exists()) {
        await setDoc(hRef, {
          id: historyId,
          userId: viewerUid,
          videoId: video.id,
          videoTitle: video.title.slice(0, 150),
          thumbnailUrl: video.thumbnailUrl.slice(0, 1000),
          channelName: video.channelName.slice(0, 80),
          durationSec: Math.max(0, Math.round(video.durationSec)),
          progressSec: Math.max(0, Math.round(progressSec)),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(hRef, {
          progressSec: Math.max(0, Math.round(progressSec)),
          durationSec: Math.max(0, Math.round(video.durationSec)),
          videoTitle: video.title.slice(0, 150),
          thumbnailUrl: video.thumbnailUrl.slice(0, 1000),
          channelName: video.channelName.slice(0, 80),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `watchHistory/${historyId}`);
    }
  }
}

export async function removeWatchHistoryItem(historyId: string) {
  try {
    await deleteDoc(doc(db, 'watchHistory', historyId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `watchHistory/${historyId}`);
  }
}

export async function toggleVideoReaction(
  video: VideoItem,
  actor: UserPublic,
  desiredType: 'like' | 'dislike'
): Promise<'like' | 'dislike' | null> {
  const reactionRef = doc(db, 'videos', video.id, 'reactions', actor.uid);
  const videoRef = doc(db, 'videos', video.id);

  let resultingReaction: 'like' | 'dislike' | null = null;
  let shouldNotifyLike = false;

  try {
    await runTransaction(db, async (tx) => {
      const vSnap = await tx.get(videoRef);
      if (!vSnap.exists()) throw new Error('Video not found.');
      const rSnap = await tx.get(reactionRef);
      const currentLikes = vSnap.data().likesCount || 0;
      const currentDislikes = vSnap.data().dislikesCount || 0;

      if (!rSnap.exists()) {
        tx.set(reactionRef, {
          userId: actor.uid,
          videoId: video.id,
          type: desiredType,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(videoRef, {
          likesCount: desiredType === 'like' ? currentLikes + 1 : currentLikes,
          dislikesCount: desiredType === 'dislike' ? currentDislikes + 1 : currentDislikes,
          updatedAt: serverTimestamp(),
        });
        resultingReaction = desiredType;
        if (desiredType === 'like') shouldNotifyLike = true;
      } else {
        const prevType = rSnap.data().type as 'like' | 'dislike';
        if (prevType === desiredType) {
          tx.delete(reactionRef);
          tx.update(videoRef, {
            likesCount: prevType === 'like' ? Math.max(0, currentLikes - 1) : currentLikes,
            dislikesCount: prevType === 'dislike' ? Math.max(0, currentDislikes - 1) : currentDislikes,
            updatedAt: serverTimestamp(),
          });
          resultingReaction = null;
        } else {
          tx.update(reactionRef, {
            type: desiredType,
            updatedAt: serverTimestamp(),
          });
          tx.update(videoRef, {
            likesCount: desiredType === 'like' ? currentLikes + 1 : Math.max(0, currentLikes - 1),
            dislikesCount: desiredType === 'dislike' ? currentDislikes + 1 : Math.max(0, currentDislikes - 1),
            updatedAt: serverTimestamp(),
          });
          resultingReaction = desiredType;
          if (desiredType === 'like') shouldNotifyLike = true;
        }
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `videos/${video.id}/reactions/${actor.uid}`);
  }

  if (shouldNotifyLike && video.ownerId !== actor.uid) {
    await createNotification({
      recipientId: video.ownerId,
      actorId: actor.uid,
      actorName: actor.username,
      actorAvatar: actor.photoURL,
      type: 'like',
      videoId: video.id,
      message: `${actor.username} liked "${video.title.slice(0, 60)}"`,
    });
  }

  return resultingReaction;
}

export async function addVideoComment(
  video: VideoItem,
  author: UserPublic,
  text: string,
  parentComment?: CommentItem
): Promise<CommentItem> {
  const commentId = makeId('cmt');
  const trimmed = text.trim().slice(0, 1500);
  if (!trimmed) throw new Error('Comment cannot be empty.');

  const commentDoc: CommentItem = {
    id: commentId,
    videoId: video.id,
    authorId: author.uid,
    authorName: author.username.slice(0, 80),
    authorAvatar: author.photoURL.slice(0, 1000),
    parentCommentId: parentComment ? parentComment.id : '',
    text: trimmed,
    likesCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const vRef = doc(db, 'videos', video.id);
      const vSnap = await tx.get(vRef);
      if (!vSnap.exists()) throw new Error('Video not found.');
      tx.set(doc(db, 'videos', video.id, 'comments', commentId), commentDoc);
      tx.update(vRef, {
        commentsCount: (vSnap.data().commentsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `videos/${video.id}/comments/${commentId}`);
  }

  if (parentComment && parentComment.authorId !== author.uid) {
    await createNotification({
      recipientId: parentComment.authorId,
      actorId: author.uid,
      actorName: author.username,
      actorAvatar: author.photoURL,
      type: 'reply',
      videoId: video.id,
      message: `${author.username} replied: "${trimmed.slice(0, 70)}"`,
    });
  } else if (!parentComment && video.ownerId !== author.uid) {
    await createNotification({
      recipientId: video.ownerId,
      actorId: author.uid,
      actorName: author.username,
      actorAvatar: author.photoURL,
      type: 'comment',
      videoId: video.id,
      message: `${author.username} commented on "${video.title.slice(0, 50)}"`,
    });
  }

  return commentDoc;
}

export async function toggleCommentLike(videoId: string, commentId: string, uid: string): Promise<boolean> {
  const likeRef = doc(db, 'videos', videoId, 'comments', commentId, 'likes', uid);
  const cmtRef = doc(db, 'videos', videoId, 'comments', commentId);
  let liked = false;
  try {
    await runTransaction(db, async (tx) => {
      const cSnap = await tx.get(cmtRef);
      if (!cSnap.exists()) throw new Error('Comment not found.');
      const lSnap = await tx.get(likeRef);
      const count = cSnap.data().likesCount || 0;
      if (!lSnap.exists()) {
        tx.set(likeRef, { userId: uid, commentId, createdAt: serverTimestamp() });
        tx.update(cmtRef, { likesCount: count + 1, updatedAt: serverTimestamp() });
        liked = true;
      } else {
        tx.delete(likeRef);
        tx.update(cmtRef, { likesCount: Math.max(0, count - 1), updatedAt: serverTimestamp() });
        liked = false;
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `videos/${videoId}/comments/${commentId}/likes/${uid}`);
  }
  return liked;
}

export async function deleteComment(videoId: string, commentId: string) {
  try {
    await runTransaction(db, async (tx) => {
      const vRef = doc(db, 'videos', videoId);
      const cRef = doc(db, 'videos', videoId, 'comments', commentId);
      const vSnap = await tx.get(vRef);
      tx.delete(cRef);
      if (vSnap.exists()) {
        tx.update(vRef, {
          commentsCount: Math.max(0, (vSnap.data().commentsCount || 0) - 1),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `videos/${videoId}/comments/${commentId}`);
  }
}

export async function toggleChannelSubscription(
  subscriber: UserPublic,
  channel: { uid: string; username: string; photoURL: string }
): Promise<boolean> {
  const subId = `${subscriber.uid}_${channel.uid}`;
  const subRef = doc(db, 'subscriptions', subId);
  const channelRef = doc(db, 'users', channel.uid);
  let subscribed = false;

  try {
    await runTransaction(db, async (tx) => {
      const sSnap = await tx.get(subRef);
      const cSnap = await tx.get(channelRef);
      if (!cSnap.exists()) throw new Error('Channel does not exist.');
      const currentSubs = cSnap.data().subscriberCount || 0;

      if (!sSnap.exists()) {
        tx.set(subRef, {
          id: subId,
          subscriberId: subscriber.uid,
          channelId: channel.uid,
          channelName: channel.username.slice(0, 80),
          channelAvatar: channel.photoURL.slice(0, 1000),
          notificationsOn: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(channelRef, {
          subscriberCount: currentSubs + 1,
          updatedAt: serverTimestamp(),
        });
        subscribed = true;
      } else {
        tx.delete(subRef);
        tx.update(channelRef, {
          subscriberCount: Math.max(0, currentSubs - 1),
          updatedAt: serverTimestamp(),
        });
        subscribed = false;
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `subscriptions/${subId}`);
  }

  if (subscribed && channel.uid !== subscriber.uid) {
    await createNotification({
      recipientId: channel.uid,
      actorId: subscriber.uid,
      actorName: subscriber.username,
      actorAvatar: subscriber.photoURL,
      type: 'subscribe',
      videoId: '',
      message: `${subscriber.username} subscribed to your channel`,
    });
  }

  return subscribed;
}

export async function toggleSubscriptionBell(subId: string, notificationsOn: boolean) {
  try {
    await updateDoc(doc(db, 'subscriptions', subId), {
      notificationsOn,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `subscriptions/${subId}`);
  }
}

export async function createCustomPlaylist(
  ownerId: string,
  title: string,
  description: string,
  visibility: 'public' | 'private',
  initialVideoIds: string[] = [],
  thumbnailUrl = ''
): Promise<PlaylistItem> {
  const id = makeId('pl');
  const pl: PlaylistItem = {
    id,
    ownerId,
    title: title.trim().slice(0, 100),
    description: description.trim().slice(0, 1000),
    visibility,
    systemType: 'custom',
    videoIds: initialVideoIds.slice(0, 100),
    thumbnailUrl: thumbnailUrl.slice(0, 1000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'playlists', id), pl);
    return pl;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `playlists/${id}`);
  }
}

export async function updatePlaylistDetails(
  playlistId: string,
  patch: Partial<Pick<PlaylistItem, 'title' | 'description' | 'visibility' | 'videoIds' | 'thumbnailUrl'>>
) {
  try {
    await updateDoc(doc(db, 'playlists', playlistId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `playlists/${playlistId}`);
  }
}

export async function deleteCustomPlaylist(playlistId: string) {
  try {
    await deleteDoc(doc(db, 'playlists', playlistId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `playlists/${playlistId}`);
  }
}

export async function toggleVideoInPlaylist(playlist: PlaylistItem, video: VideoItem): Promise<boolean> {
  const exists = playlist.videoIds.includes(video.id);
  const nextIds = exists
    ? playlist.videoIds.filter((id) => id !== video.id)
    : [video.id, ...playlist.videoIds].slice(0, 100);
  await updatePlaylistDetails(playlist.id, {
    videoIds: nextIds,
    thumbnailUrl: playlist.thumbnailUrl || video.thumbnailUrl || '',
  });
  return !exists;
}

export async function createNotification(payload: {
  recipientId: string;
  actorId: string;
  actorName: string;
  actorAvatar: string;
  type: NotificationItem['type'];
  videoId: string;
  message: string;
}) {
  const id = makeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientId: payload.recipientId,
      actorId: payload.actorId,
      actorName: payload.actorName.slice(0, 80),
      actorAvatar: payload.actorAvatar.slice(0, 1000),
      type: payload.type,
      videoId: payload.videoId.slice(0, 128),
      message: payload.message.slice(0, 300),
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationAsRead(notificationId: string) {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(notifications: NotificationItem[]) {
  const unread = notifications.filter((n) => !n.isRead);
  await Promise.all(unread.map((n) => markNotificationAsRead(n.id)));
}

export async function createCommunityPost(channel: UserPublic, text: string, imageUrl = ''): Promise<CommunityPost> {
  const id = makeId('post');
  const post: CommunityPost = {
    id,
    channelId: channel.uid,
    channelName: channel.username.slice(0, 80),
    channelAvatar: channel.photoURL.slice(0, 1000),
    text: text.trim().slice(0, 2000),
    imageUrl: imageUrl.slice(0, 1000),
    likesCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'communityPosts', id), post);
    return post;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `communityPosts/${id}`);
  }
}

export async function likeCommunityPost(postId: string, currentLikes: number) {
  try {
    await updateDoc(doc(db, 'communityPosts', postId), {
      likesCount: currentLikes + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communityPosts/${postId}`);
  }
}

export async function submitReport(
  reporterId: string,
  targetType: ReportItem['targetType'],
  targetId: string,
  reason: string,
  details: string
) {
  const id = makeId('rpt');
  try {
    await setDoc(doc(db, 'reports', id), {
      id,
      reporterId,
      targetType,
      targetId,
      reason: reason.slice(0, 120),
      details: details.slice(0, 1000),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logSecurityEvent(reporterId, 'REPORT_SUBMITTED', `${targetType}:${targetId}`, 'warning', reason);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${id}`);
  }
}

export async function logSecurityEvent(
  actorId: string,
  action: string,
  target: string,
  severity: SecurityLogItem['severity'],
  details: string
) {
  const id = makeId('log');
  try {
    await setDoc(doc(db, 'securityLogs', id), {
      id,
      actorId,
      action: action.slice(0, 80),
      target: target.slice(0, 200),
      severity,
      details: details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit telemetry
  }
}

export async function adminUpdateReportStatus(
  adminUid: string,
  reportId: string,
  status: ReportItem['status']
) {
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logSecurityEvent(adminUid, 'ADMIN_REPORT_STATUS', reportId, 'info', `Marked report ${status}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function adminSetVideoStatus(
  adminUid: string,
  videoId: string,
  status: 'active' | 'removed'
) {
  try {
    await updateDoc(doc(db, 'videos', videoId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logSecurityEvent(
      adminUid,
      status === 'removed' ? 'ADMIN_VIDEO_REMOVED' : 'ADMIN_VIDEO_RESTORED',
      videoId,
      status === 'removed' ? 'critical' : 'info',
      `Set video status to ${status}`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `videos/${videoId}`);
  }
}

export async function adminSetUserSuspended(
  adminUid: string,
  targetUid: string,
  isSuspended: boolean
) {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      isSuspended,
      updatedAt: serverTimestamp(),
    });
    await logSecurityEvent(
      adminUid,
      isSuspended ? 'ADMIN_USER_SUSPENDED' : 'ADMIN_USER_REINSTATED',
      targetUid,
      isSuspended ? 'critical' : 'info',
      `Set user suspended=${isSuspended}`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminToggleMonetization(
  adminUid: string,
  targetUid: string,
  eligible: boolean
) {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      monetizationEligible: eligible,
      updatedAt: serverTimestamp(),
    });
    await logSecurityEvent(adminUid, 'ADMIN_MONETIZATION_UPDATE', targetUid, 'info', `Monetization=${eligible}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function fetchUserTheme(uid: string): Promise<ThemeMode | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'account'));
    if (snap.exists()) {
      return (snap.data().themePreference as ThemeMode) || 'dark';
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchChannelCommentsForCreator(videoIds: string[]): Promise<CommentItem[]> {
  if (videoIds.length === 0) return [];
  const results: CommentItem[] = [];
  await Promise.all(
    videoIds.slice(0, 12).map(async (vid) => {
      try {
        const snap = await getDocs(
          query(collection(db, 'videos', vid, 'comments'), orderBy('createdAt', 'desc'), limit(25))
        );
        snap.docs.forEach((d) => results.push(d.data() as CommentItem));
      } catch {
        // Ignore individual read failures
      }
    })
  );
  return results;
}
