import { useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { readQueue, writeQueue, isOnline } from '../lib/offline';

export const useOfflineSync = (user, toast) => {
  const flush = useCallback(async () => {
    if (!user?.id || !isOnline()) return;
    const snapshot = readQueue();
    if (!snapshot.length) return;

    const keyOf = (action) => action.queueId
      || `${action.queuedAt}|${action.type}|${JSON.stringify(action.payload)}`;
    const doneKeys = new Set();
    let synced = 0;

    for (const action of snapshot) {
      try {
        if (action.type === 'create-post') {
          const { error } = await supabase
            .from('posts')
            .insert({ ...action.payload, author_id: user.id, is_draft: false });
          if (error) throw error;
        } else if (action.type === 'like') {
          const { error } = await supabase.from('likes').insert(action.payload);
          if (error && error.code !== '23505') throw error;
        } else if (action.type === 'unlike') {
          const { error } = await supabase
            .from('likes')
            .delete()
            .eq('post_id', action.payload.post_id)
            .eq('user_id', action.payload.user_id);
          if (error) throw error;
        } else if (action.type === 'dm') {
          const { error } = await supabase.from('direct_messages').insert(action.payload);
          if (error) throw error;
        } else if (action.type === 'channel-message') {
          const { error } = await supabase.from('messages').insert(action.payload);
          if (error) throw error;
        } else {
          continue;
        }

        doneKeys.add(keyOf(action));
        synced += 1;
      } catch {
        // Failed actions stay in the queue for the next flush.
      }
    }

    const current = readQueue();
    writeQueue(current.filter((action) => !doneKeys.has(keyOf(action))));

    if (synced > 0) {
      toast({
        type: 'success',
        title: `Synced ${synced} action${synced > 1 ? 's' : ''}`,
        body: 'Your offline changes are now live',
      });
    }
  }, [user?.id, toast]);

  useEffect(() => {
    flush();
    const onOnline = () => flush();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flush]);

  return flush;
};
