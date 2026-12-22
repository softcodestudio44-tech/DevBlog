// Pure, side-effect-free helpers shared by the authentication flows.
// They are deliberately dependency-free so they can be unit-tested in
// isolation (Node) without a browser or React runtime.

/**
 * Validate a post-login redirect target.
 *
 * Only same-origin absolute paths are allowed. Anything that could resolve to
 * an external destination — protocol-relative URLs, backslashes, encoded
 * backslashes/slashes, or malformed percent-encoding — is rejected and
 * replaced with the fallback. Legitimate internal paths (including query
 * strings and fragments) are preserved.
 *
 * @param {*} value The redirect target to validate.
 * @param {string} fallback Value returned when `value` is unsafe.
 * @returns {string}
 */
export const getSafeRedirect = (value, fallback = '/') => {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return fallback;
  }
  // Must be an absolute path.
  if (!value.startsWith('/')) return fallback;

  // Reject malformed percent-encoding (dangling '%', '%2', invalid hex, etc.).
  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }

  // Reject control characters (null, CR, LF, tab, ...).
  if (/[\u0000-\u001F\u007F]/.test(decoded)) return fallback;
  if (!decoded.startsWith('/')) return fallback;

  // Reject protocol-relative and backslash-normalized variants. Decoding first
  // means encoded tricks (%2F, %5C) are caught here too.
  if (decoded.startsWith('//') || decoded.startsWith('/\\')) return fallback;
  if (decoded.includes('\\')) return fallback;

  // Final safety net: resolve against the current origin and confirm the result
  // stays on this origin. This catches anything the structural checks above
  // miss once the browser normalizes the URL.
  if (typeof window !== 'undefined') {
    try {
      const resolved = new URL(decoded, window.location.origin);
      if (resolved.origin !== window.location.origin) return fallback;
    } catch {
      return fallback;
    }
  }

  return value;
};

/**
 * Merge the authenticated Supabase user with the public profile row.
 *
 * The authenticated user's email always takes precedence over the profile's,
 * which can lag behind after an email change. This only produces a local state
 * object — it never writes to the database and never bypasses RLS.
 *
 * @param {object|null} authUser The user from the Supabase session.
 * @param {object|null} profile The public profile row.
 * @returns {object|null}
 */
export const mergeAuthUser = (authUser, profile) => {
  if (!authUser) return null;
  const merged = { ...authUser, ...(profile || {}) };
  if (authUser.email) merged.email = authUser.email;
  return merged;
};

export default getSafeRedirect;
