import { supabase } from './supabase';

// In-memory + sessionStorage cache of lightweight profiles so realtime
// INSERT rows (which arrive without join data) can be rendered instantly
// and hydrated in the background without a blocking REST round-trip.
const cache = {};
const KEY = 'devblog-profile-cache';
const TTL = 30 * 60 * 1000;

const readPersisted = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
};

const writePersisted = () => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // sessionStorage may be unavailable (Safari private) — ignore
  }
};

const persisted = readPersisted();
for (const [id, val] of Object.entries(persisted)) {
  if (val && val.ts && Date.now() - val.ts < TTL) {
    cache[id] = val.profile;
  }
}

export const getProfileCache = (id) => cache[id] || null;

export const setProfileCache = (id, profile) => {
  if (!id || !profile) return;
  cache[id] = profile;
  writePersisted();
};

export const hydrateProfile = async (id) => {
  if (!id) return null;
  const cached = getProfileCache(id);
  if (cached) return cached;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, name, avatar, email')
      .eq('id', id)
      .single();
    if (error || !data) return null;
    setProfileCache(id, data);
    return data;
  } catch {
    return null;
  }
};