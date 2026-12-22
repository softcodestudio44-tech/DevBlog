import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { sendNotification } from '../lib/notify';
import { isOnline, enqueueAction } from '../lib/offline';
import { getProfileCache, hydrateProfile, setProfileCache } from '../lib/profileCache';
import { useRealtimeFallback } from './useRealtimeFallback';

const DM_SELECT = `
  *,
  sender:profiles!direct_messages_sender_id_fkey(id, name, avatar),
  recipient:profiles!direct_messages_recipient_id_fkey(id, name, avatar)
`;

export const useDirectMessages = (otherUserId) => {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const otherUserRef = useRef(otherUserId);
  const latestRef = useRef(null);

  useEffect(() => {
    otherUserRef.current = otherUserId;
  }, [otherUserId]);

  // Seed the profile cache with the local user so realtime echoes render instantly
  useEffect(() => {
    if (user?.id) {
      setProfileCache(user.id, { id: user.id, name: user.name, avatar: user.avatar, role: user.role });
    }
  }, [user?.id, user?.name, user?.avatar, user?.role]);

  // Fetch DMs between current user and other user
  const fetchMessages = useCallback(async () => {
    if (!otherUserId || !user?.id) {
      setMessages([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data, error } = await supabase
        .from('direct_messages')
        .select(DM_SELECT)
        .or(`and(sender_id.eq.${user.id},recipient_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},recipient_id.eq.${user.id})`)
        .is('deleted_at', null)
        .order('created_at', { ascending: true });

      if (error) throw error;
      setMessages(data || []);
      if (data && data.length) {
        latestRef.current = data[data.length - 1].created_at;
      } else {
        latestRef.current = null;
      }
    } catch (err) {
      console.error('Error fetching DMs:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [otherUserId, user?.id]);

  // Incremental catch-up poll for DMs the realtime pipeline missed.
  const pollNew = useCallback(async () => {
    if (!otherUserId || !user?.id || !latestRef.current) return;
    try {
      const { data, error } = await supabase
        .from('direct_messages')
        .select(DM_SELECT)
        .or(`and(sender_id.eq.${user.id},recipient_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},recipient_id.eq.${user.id})`)
        .is('deleted_at', null)
        .gte('created_at', latestRef.current)
        .order('created_at', { ascending: true });

      if (error) throw error;
      if (!data || !data.length) return;

      const latestPolled = data[data.length - 1].created_at;
      if (String(latestPolled).localeCompare(String(latestRef.current)) > 0) {
        latestRef.current = latestPolled;
      }

      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const fresh = data.filter((m) => !seen.has(m.id));
        if (!fresh.length) return prev;
        const merged = [...prev, ...fresh];
        merged.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
        return merged;
      });
    } catch (err) {
      console.error('Error polling DMs:', err);
    }
  }, [otherUserId, user?.id]);

  // Subscribe to new DMs
  useEffect(() => {
    if (!otherUserId || !user?.id) return;

    fetchMessages();

    const channel = supabase
      .channel(`dm:${user.id}:${otherUserId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'direct_messages',
          filter: `and(sender_id=eq.${user.id},recipient_id=eq.${otherUserId})`,
        },
        async (payload) => {
          const row = payload.new;
          const sender = getProfileCache(row.sender_id)
            || { id: row.sender_id, name: '…', avatar: null };
          const recipient = getProfileCache(row.recipient_id)
            || (otherUserRef.current ? { id: otherUserRef.current, name: '…', avatar: null } : { id: row.recipient_id, name: '…', avatar: null });
          setMessages((prev) => {
            if (prev.some((m) => m.id === row.id)) return prev;
            return [...prev, { ...row, sender, recipient }];
          });
          const ids = [...new Set([row.sender_id, row.recipient_id])];
          await Promise.all(ids.map((id) => hydrateProfile(id))).then((profiles) => {
            const hydrated = {};
            profiles.forEach((p, i) => { if (p) hydrated[ids[i]] = p; });
            setMessages((prev) =>
              prev.map((m) =>
                m.id === row.id
                  ? {
                      ...m,
                      sender: hydrated[row.sender_id] || m.sender,
                      recipient: hydrated[row.recipient_id] || m.recipient,
                    }
                  : m
              )
            );
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'direct_messages',
          filter: `and(sender_id=eq.${otherUserId},recipient_id=eq.${user.id})`,
        },
        async (payload) => {
          const row = payload.new;
          const sender = getProfileCache(row.sender_id)
            || { id: row.sender_id, name: '…', avatar: null };
          const recipient = getProfileCache(row.recipient_id)
            || (otherUserRef.current ? { id: otherUserRef.current, name: '…', avatar: null } : { id: row.recipient_id, name: '…', avatar: null });
          setMessages((prev) => {
            if (prev.some((m) => m.id === row.id)) return prev;
            return [...prev, { ...row, sender, recipient }];
          });
          const ids = [...new Set([row.sender_id, row.recipient_id])];
          await Promise.all(ids.map((id) => hydrateProfile(id))).then((profiles) => {
            const hydrated = {};
            profiles.forEach((p, i) => { if (p) hydrated[ids[i]] = p; });
            setMessages((prev) =>
              prev.map((m) =>
                m.id === row.id
                  ? {
                      ...m,
                      sender: hydrated[row.sender_id] || m.sender,
                      recipient: hydrated[row.recipient_id] || m.recipient,
                    }
                  : m
              )
            );
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'direct_messages',
          filter: `and(sender_id=eq.${user.id},recipient_id=eq.${otherUserId})`,
        },
        (payload) => {
          setMessages((prev) =>
            payload.new.deleted_at
              ? prev.filter((m) => m.id !== payload.new.id)
              : prev.map((m) => (m.id === payload.new.id ? { ...m, ...payload.new } : m))
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'direct_messages',
          filter: `and(sender_id=eq.${otherUserId},recipient_id=eq.${user.id})`,
        },
        (payload) => {
          setMessages((prev) =>
            payload.new.deleted_at
              ? prev.filter((m) => m.id !== payload.new.id)
              : prev.map((m) => (m.id === payload.new.id ? { ...m, ...payload.new } : m))
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'direct_messages',
        },
        (payload) => {
          const removed = payload.old;
          if (!removed?.id) return;
          if (removed.sender_id !== user.id && removed.recipient_id !== user.id) return;
          setMessages((prev) => prev.filter((m) => m.id !== removed.id));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [otherUserId, user?.id, fetchMessages]);

  useRealtimeFallback(pollNew, 3000);

  // Send a DM
  const sendMessage = useCallback(
    async (content, attachment = null) => {
      if (!content?.trim() && !attachment) return null;
      if (!otherUserId || !user?.id) return null;

      const messageContent = content?.trim() || '';

      // Offline: queue the DM for sync and echo it locally
      if (!isOnline()) {
        const queuedAt = new Date().toISOString();
        enqueueAction({
          type: 'dm',
          payload: {
            content: messageContent,
            sender_id: user.id,
            recipient_id: otherUserId,
            created_at: queuedAt,
            ...(attachment ? {
              attachment_url: attachment.url,
              attachment_name: attachment.name,
              attachment_type: attachment.type,
              attachment_size: attachment.size,
            } : {}),
          },
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `offline-${queuedAt}`,
            content: messageContent,
            sender_id: user.id,
            recipient_id: otherUserId,
            created_at: queuedAt,
            queued: true,
            ...(attachment || {}),
            sender: { id: user.id, name: user.name, avatar: user.avatar },
          },
        ]);
        return { id: `offline-${queuedAt}`, queued: true };
      }

      try {
        // Optimistic insert: show the message instantly in the sender's UI
        // while the DB insert + realtime round-trip happens in the background.
        const tempId = `optimistic-${Date.now()}`;
        const optimisticMsg = {
          id: tempId,
          content: messageContent,
          sender_id: user.id,
          recipient_id: otherUserId,
          read_at: null,
          deleted_at: null,
          created_at: new Date().toISOString(),
          optimistic: true,
          ...(attachment || {}),
          sender: { id: user.id, name: user.name, avatar: user.avatar },
        };
        setMessages((prev) => [...prev, optimisticMsg]);

        const insertPayload = {
          content: messageContent,
          sender_id: user.id,
          recipient_id: otherUserId,
        };
        if (attachment) {
          insertPayload.attachment_url = attachment.url;
          insertPayload.attachment_name = attachment.name;
          insertPayload.attachment_type = attachment.type;
          insertPayload.attachment_size = attachment.size;
        }

        const { data, error } = await supabase
          .from('direct_messages')
          .insert(insertPayload)
          .select(DM_SELECT)
          .single();

        if (error) throw error;

        // Replace the optimistic message with the real one (dedupe by id).
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== tempId && m.id !== data.id),
          data,
        ]);

        if (otherUserId !== user.id) {
          await sendNotification({
            userId: otherUserId,
            type: 'message',
            message: `${user.name || 'Someone'} sent you a message`,
            sourceId: otherUserId,
            sourceType: 'user',
            actorId: user.id,
          });
        }
        return data;
      } catch (err) {
        console.error('Error sending DM:', err);
        setError(err.message);
        // Roll back the optimistic message on failure.
        setMessages((prev) => prev.filter((m) => !m.optimistic));
        return { error: err.message };
      }
    },
    [otherUserId, user?.id]
  );

  // Mark messages as read
  const markAsRead = useCallback(async (targetUserId = otherUserId) => {
    const peerId = targetUserId || otherUserId;
    if (!peerId || !user?.id) return;

    try {
      const { error } = await supabase
        .from('direct_messages')
        .update({ read_at: new Date().toISOString() })
        .eq('sender_id', peerId)
        .eq('recipient_id', user.id)
        .is('read_at', null);

      if (error) throw error;
    } catch (err) {
      console.error('Error marking DMs as read:', err);
    }
  }, [otherUserId, user?.id]);

  // Delete a DM.
  // mode 'everyone' -> soft delete (deleted_at) visible to everyone.
  // mode 'me'       -> hide it locally only.
  // mode 'hard'     -> permanently remove the row (admin).
  const deleteMessage = useCallback(
    async (messageId, { mode = 'everyone' } = {}) => {
      try {
        if (mode === 'hard') {
          const { error } = await supabase
            .from('direct_messages')
            .delete()
            .eq('id', messageId);
          if (error) throw error;
          setMessages((prev) => prev.filter((m) => m.id !== messageId));
          return true;
        }

        if (mode === 'everyone') {
          const { error } = await supabase
            .from('direct_messages')
            .update({ deleted_at: new Date().toISOString() })
            .eq('id', messageId);
          if (error) throw error;
          setMessages((prev) => prev.filter((m) => m.id !== messageId));
          return true;
        }

        // mode 'me'
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
        return true;
      } catch (err) {
        console.error('Error deleting DM:', err);
        setError(err.message);
        return false;
      }
    },
    []
  );

  return {
    messages,
    loading,
    error,
    sendMessage,
    deleteMessage,
    markAsRead,
    refresh: fetchMessages,
  };
};

export default useDirectMessages;
