const AUTH_ERROR_RULES = [
  [/invalid login credentials|invalid email or password/i, 'Incorrect email or password. Please try again.'],
  [/email not confirmed|confirm your email/i, 'Please confirm your email address before signing in.'],
  [/user already registered|already registered/i, 'An account with this email already exists. Try signing in instead.'],
  [/user not found|no user found/i, 'No account was found for that email address.'],
  [/password should be at least|password.*too short/i, 'Password must be at least 6 characters long.'],
  [/weak password|password is too weak/i, 'Please choose a stronger password.'],
  [/invalid.*email|email.*invalid|unable to validate email/i, 'Please enter a valid email address.'],
  [/reauthentication.*required|reauthentication/i, 'For security, please sign out and sign back in before making this change.'],
  [/new password should be different/i, 'Your new password must be different from your current password.'],
  [/email.*already.*(?:confirmed|verified)|already.*(?:confirmed|verified)/i, 'This email is already confirmed — you can sign in now.'],
  [/for security purposes.*(?:after|wait|request this)|resend.*(?:wait|cooldown|minute)/i, 'Please wait a moment before requesting another email.'],
  [/otp expired|token has expired|link.*expired|expired/i, 'This link has expired. Please request a new one.'],
  [/for security purposes|rate limit|too many requests/i, 'Too many attempts. Please wait a moment and try again.'],
  [/sign(?:-|\s)?ups?\s+(?:are\s+)?not\s+(?:allowed|enabled)/i, 'New sign-ups are currently disabled. Please try again later.'],
  [/email\s+(?:is\s+)?not\s+allowed/i, 'This email address is not allowed to sign up.'],
  [/popup.*(?:closed|cancelled)|(?:closed|cancelled).*popup|user\s+cancelled/i, 'Sign-in was cancelled. Please try again.'],
  [/invalid state|invalid oauth|oauth.*(?:error|failed)|provider.*error/i, 'Something went wrong with the sign-in provider. Please try again.'],
  [/session.*(?:expired|invalid)|expired.*session/i, 'Your session has expired. Please sign in again.'],
  [/failed to fetch|network|fetch failed|timed? ?out/i, 'Network problem. Check your connection and try again.'],
];

export const formatAuthError = (error, fallback = 'Unable to complete the request. Please try again.') => {
  const message = typeof error === 'string' ? error : error?.message || '';
  for (const [pattern, friendly] of AUTH_ERROR_RULES) {
    if (pattern.test(message)) return friendly;
  }
  return fallback;
};

export default formatAuthError;
