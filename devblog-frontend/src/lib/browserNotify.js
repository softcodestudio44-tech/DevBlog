// Desktop/browser notification popups with click-to-navigate.
// Works while the app tab is open (even in the background); a service
// worker handling 'push' events covers the closed-tab case (see /sw.js).
import { playChime } from './sound';

const ICON = '/maskable-icon-192x192.png';

const permissionGranted = () =>
  'Notification' in window && Notification.permission === 'granted';

export const requestNotificationPermission = async () => {
  if (!('Notification' in window)) return false;
  try {
    const result = await Notification.requestPermission();
    return result === 'granted';
  } catch {
    return false;
  }
};

// Notification type -> chime kind
export const chimeForType = (type) => {
  switch (type) {
    case 'message':
    case 'dm':
      return 'dm';
    case 'channel':
    case 'channel_message':
      return 'channel';
    case 'post':
      return 'post';
    case 'join':
      return 'join';
    default:
      return 'social';
  }
};

export const navigateToNotification = (notification) => {
  const type = notification?.type;
  let url = null;
  if (type === 'like' || type === 'comment' || type === 'reply') {
    url = notification.source_id ? `/post/${notification.source_id}` : '/';
  } else if (type === 'follow' || type === 'join') {
    const id = notification.actor_id || notification.source_id;
    url = id ? `/user/${id}` : '/';
  } else if (type === 'message' || type === 'dm') {
    const id = notification.actor_id || notification.source_id;
    url = id ? `/messages?user=${id}` : '/messages';
  } else if (type === 'channel') {
    url = notification.source_id ? `/community?channel=${notification.source_id}` : '/community';
  } else if (type === 'post') {
    url = notification.source_id ? `/post/${notification.source_id}` : '/';
  } else if (type === 'mention') {
    url = notification.source_id ? `/post/${notification.source_id}` : '/';
  }
  return url;
};

// Popup + chime. `alreadyNotifiedIds` gives callers a way to avoid duplicates.
export const fireNotification = (notification, opts = {}) => {
  const { force = false } = opts;
  if (!notification?.message || !notification?.id) return;

  const gotPermission = permissionGranted();
  if (!gotPermission) return;

  const url = navigateToNotification(notification);

  try {
    const n = new Notification('DevBlog', {
      body: notification.message,
      icon: ICON,
      tag: `devblog-${notification.type}`,
      renotify: false,
      silent: true,
    });
    n.onclick = () => {
      window.focus();
      if (url) window.location.assign(url);
      n.close();
    };
  } catch (err) {
    console.debug('Notification skipped:', err && err.message);
  }

  if (opts.sound === false) return;
  playChime(chimeForType(notification.type));
};

export default fireNotification;