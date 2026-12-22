import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { fireNotification, requestNotificationPermission } from '../lib/browserNotify';
import { hydrateProfile } from '../lib/profileCache';
import { useRealtimeFallback } from './useRealtimeFallback';

// The app route the user should be on for a given notification type.
const relevantPath = (type, sourceId, actorId) => {
  if (type === 'channel') return '/community';
  if (type === 'message' || type === 'dm') return '/messages';
  if (type === 'post' || type === 'like' || type === 'comment' || type === 'reply' || type === 'mention') {
    return sourceId ? `/post/${sourceId}` : null;
  }
  if (type === 'follow' || type === 'join') {
    return actorId || sourceId ? `/user/${actorId || sourceId}` : null;
  }
  return null;
};

export const useNotifications = () => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const popupIdsRef = useRef(new Set());
  const latestRef = useRef(null);

  // Best-effort: request permission once per session (user gesture not
  // required in most browsers from a hook, but harmless to try).
  useEffect(() => {
    if (!user?.id) return;
    if ('Notification' in window && Notification.permission === 'default') {
      requestNotificationPermission();
    }
  }, [user?.id]);

  // Fetch notifications
  const fetchNotifications = useCallback(async () => {
    if (!user?.id) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data, error } = await supabase
        .from('notifications')
        .select(`
          *,
          actor:profiles!notifications_actor_id_fkey(id, name, avatar)
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      const loaded = data || [];
      setNotifications(loaded);
      setUnreadCount(loaded.filter((n) => !n.read).length);
      popupIdsRef.current = new Set(loaded.map((n) => n.id));
      if (loaded.length) {
        latestRef.current = loaded[0].created_at;
      } else {
        latestRef.current = null;
      }
    } catch (err) {
      console.error('Error fetching notifications:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  // Shared ingest for one new notification (realtime and poll paths).
  const handleNewNotification = useCallback((newNotification) => {
    if (!newNotification || !newNotification.id) return;
    // Already ingested (realtime or earlier poll run): skip without double-counting.
    if (popupIdsRef.current.has(newNotification.id)) return;
    popupIdsRef.current.add(newNotification.id);

    if (latestRef.current && String(newNotification.created_at).localeCompare(String(latestRef.current)) > 0) {
      latestRef.current = newNotification.created_at;
    }

    setNotifications((prev) => {
      const existing = prev.find((n) => n.id === newNotification.id);
      const merged = existing
        ? { ...existing, ...newNotification, actor: newNotification.actor || existing.actor }
        : newNotification;
      return [merged, ...prev.filter((n) => n.id !== newNotification.id)];
    });
    if (!newNotification.read) {
      setUnreadCount((prev) => prev + 1);
    }

    // Desktop popup + chime: once per notification id. Suppressed only
    // when the user is actively looking at the relevant page and the
    // tab is focused (they can already see it). Works in background tabs.
    const path = relevantPath(newNotification.type, newNotification.source_id, newNotification.actor_id);
    const focusedOnSource = document.hasFocus() && path && window.location.pathname === path;
    if (!focusedOnSource) {
      fireNotification(newNotification);
    }
  }, []);

  // Incremental catch-up poll for notifications the realtime pipeline missed.
  const pollNew = useCallback(async () => {
    if (!user?.id || !latestRef.current) return;
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select(`
          *,
          actor:profiles!notifications_actor_id_fkey(id, name, avatar)
        `)
        .eq('user_id', user.id)
        .gt('created_at', latestRef.current)
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (!data || !data.length) return;

      let maxSeen = latestRef.current;
      for (let i = data.length - 1; i >= 0; i--) {
        handleNewNotification(data[i]);
        if (data[i].created_at && String(data[i].created_at).localeCompare(String(maxSeen)) > 0) {
          maxSeen = data[i].created_at;
        }
      }
      latestRef.current = maxSeen;
    } catch (err) {
      console.error('Error polling notifications:', err);
    }
  }, [user?.id, handleNewNotification]);

  // Subscribe to new notifications
  useEffect(() => {
    if (!user?.id) return;

    fetchNotifications();

    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.id}`,
        },
        async (payload) => {
          const row = payload.new;
          const actor = await hydrateProfile(row.actor_id);
          handleNewNotification({ ...row, actor: actor || undefined });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, fetchNotifications, handleNewNotification]);

  useRealtimeFallback(pollNew, 3000);

  // Mark a single notification as read
  const markAsRead = useCallback(
    async (notificationId) => {
      try {
        const { error } = await supabase
          .from('notifications')
          .update({ read: true })
          .eq('id', notificationId);
        if (error) throw error;
        setNotifications((prev) =>
          prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
        return true;
      } catch (err) {
        console.error('Error marking notification as read:', err);
        return false;
      }
    },
    []
  );

  // Mark all notifications as read
  const markAllAsRead = useCallback(async () => {
    if (!user?.id) return;

    try {
      const { error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('user_id', user.id)
        .eq('read', false);
      if (error) throw error;
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
      return true;
    } catch (err) {
      console.error('Error marking all notifications as read:', err);
      return false;
    }
  }, [user?.id]);

  return {
    notifications,
    unreadCount,
    loading,
    error,
    markAsRead,
    markAllAsRead,
    refresh: fetchNotifications,
  };
};

export default useNotifications;