import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { isOnline, enqueueAction } from '../lib/offline';
import { getProfileCache, hydrateProfile, setProfileCache } from '../lib/profileCache';
import { useRealtimeFallback } from './useRealtimeFallback';

const MESSAGE_SELECT = `*, author:profiles(id, name, avatar, role)`;

export const useMessages = (channelId) => {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const channelRef = useRef(channelId);
  const latestRef = useRef(null);

  const ensureMembership = useCallback(async () => {
    if (!channelId || !user?.id) return;
    try {
      const { error } = await supabase
        .from('channel_members')
        .upsert(
          { channel_id: channelId, user_id: user.id },
          { onConflict: 'channel_id,user_id', ignoreDuplicates: true }
        );
      if (error && error.code !== '23505') {
        console.warn('Could not join channel:', error.message);
      }
    } catch (err) {
      console.warn('Could not join channel:', err);
    }
  }, [channelId, user?.id]);

  // Seed the profile cache with the local user so realtime echoes render instantly
  useEffect(() => {
    if (user?.id) {
      setProfileCache(user.id, { id: user.id, name: user.name, avatar: user.avatar, role: user.role });
    }
  }, [user?.id, user?.name, user?.avatar, user?.role]);

  useEffect(() => {
    channelRef.current = channelId;
  }, [channelId]);

  // Fetch messages for the channel
  const fetchMessages = useCallback(async () => {
    if (!channelId) {
      setMessages([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await ensureMembership();

      const { data, error } = await supabase
        .from('messages')
        .select(MESSAGE_SELECT)
        .eq('channel_id', channelId)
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
      console.error('Error fetching messages:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [channelId, ensureMembership]);

  // Incremental catch-up poll for rows the realtime pipeline missed.
  // Merges only brand-new rows, preserving optimistic/offline placeholders.
  const pollNew = useCallback(async () => {
    if (!channelId || !latestRef.current) return;
    try {
      const { data, error } = await supabase
        .from('messages')
        .select(MESSAGE_SELECT)
        .eq('channel_id', channelId)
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
      console.error('Error polling messages:', err);
    }
  }, [channelId]);

  // Subscribe to real-time messages
  useEffect(() => {
    if (!channelId) return;

    fetchMessages();

    const channel = supabase
      .channel(`messages:${channelId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId}`,
        },
        async (payload) => {
          // Append instantly from the realtime row (REPLICA IDENTITY FULL
          // delivers every column), then hydrate the author profile lazily
          // instead of blocking on an extra REST round-trip.
          const row = payload.new;
          const cached = getProfileCache(row.author_id);
          setMessages((prev) => {
            if (prev.some((m) => m.id === row.id)) return prev;
            return [...prev, { ...row, author: cached || { id: row.author_id, name: '…', avatar: null } }];
          });
          if (!cached) {
            const profile = await hydrateProfile(row.author_id);
            if (profile) {
              setMessages((prev) =>
                prev.map((m) => (m.id === row.id ? { ...m, author: profile } : m))
              );
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId}`,
        },
        (payload) => {
          const updated = payload.new;
          setMessages((prev) =>
            updated.deleted_at
              ? prev.filter((m) => m.id !== updated.id)
              : prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId}`,
        },
        (payload) => {
          setMessages((prev) => prev.filter((m) => m.id !== payload.old.id));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [channelId, fetchMessages]);

  useRealtimeFallback(pollNew, 10000);

  // Send a message
  const sendMessage = useCallback(
    async (content, attachment = null) => {
      if (!content?.trim() && !attachment) return null;
      if (!channelId || !user?.id) return null;

      const messageContent = content?.trim() || '';

      // Offline: queue the message and echo it locally
      if (!isOnline()) {
        const queuedAt = new Date().toISOString();
        enqueueAction({
          type: 'channel-message',
          payload: {
            content: messageContent,
            channel_id: channelId,
            author_id: user.id,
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
            channel_id: channelId,
            author_id: user.id,
            created_at: queuedAt,
            queued: true,
            ...(attachment || {}),
            author: { id: user.id, name: user.name, avatar: user.avatar, role: user.role },
          },
        ]);
        return { id: `offline-${queuedAt}`, queued: true };
      }

      try {
        // Optimistic insert: show the message instantly in the sender's UI.
        const tempId = `optimistic-${Date.now()}`;
        const optimisticMsg = {
          id: tempId,
          content: messageContent,
          channel_id: channelId,
          author_id: user.id,
          created_at: new Date().toISOString(),
          optimistic: true,
          ...(attachment || {}),
          author: { id: user.id, name: user.name, avatar: user.avatar, role: user.role },
        };
        setMessages((prev) => [...prev, optimisticMsg]);

        const insertPayload = {
          content: messageContent,
          channel_id: channelId,
          author_id: user.id,
        };
        if (attachment) {
          insertPayload.attachment_url = attachment.url;
          insertPayload.attachment_name = attachment.name;
          insertPayload.attachment_type = attachment.type;
          insertPayload.attachment_size = attachment.size;
        }

        const { data, error } = await supabase
          .from('messages')
          .insert(insertPayload)
          .select(MESSAGE_SELECT)
          .single();

        if (error) throw error;
        // Replace the optimistic message with the real one (dedupe by id).
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== tempId && m.id !== data.id),
          data,
        ]);
        return data;
      } catch (err) {
        console.error('Error sending message:', err);
        setError(err.message);
        setMessages((prev) => prev.filter((m) => !m.optimistic));
        return { error: err.message };
      }
    },
    [channelId, user?.id]
  );

  // Delete a message.
  // mode 'everyone' -> soft delete (deleted_at) visible to everyone.
  // mode 'me'       -> hide it locally only.
  // mode 'hard'     -> permanently remove the row (admin).
  const deleteMessage = useCallback(
    async (messageId, { mode = 'everyone' } = {}) => {
      try {
        if (mode === 'hard') {
          const { error } = await supabase
            .from('messages')
            .delete()
            .eq('id', messageId);
          if (error) throw error;
          setMessages((prev) => prev.filter((m) => m.id !== messageId));
          return true;
        }

        if (mode === 'everyone') {
          const { error } = await supabase
            .from('messages')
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
        console.error('Error deleting message:', err);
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
    refresh: fetchMessages,
  };
};

export default useMessages;
