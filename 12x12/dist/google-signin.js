const messages = {
  unavailable: 'Google sign-in is unavailable right now. You can use your email and password.',
  cancelled: 'Google sign-in was cancelled. You can try again.',
  retry: 'Google sign-in could not be completed. Start again from this page.',
  'verification-failed': 'Google could not verify your email. Try a Google account with a verified email address.',
  'link-required': 'This email already has a 12x12 account. Log in with your password, then choose Connect Google in Profile.',
  'sign-in-first': 'Log in to your 12x12 account first, then connect Google in Profile.',
  'wrong-email': 'Select the Google account with the same email as your 12x12 account.',
  'already-linked': 'This Google account or 12x12 account is already linked.',
  connected: 'Google is connected. You can use it next time you log in.',
};

export function showGoogleFeedback(element) {
  const url = new URL(location.href);
  const status = url.searchParams.get('google');
  if (!Object.hasOwn(messages, status)) return false;
  element.textContent = messages[status];
  element.dataset.tone = status === 'connected' ? 'success' : 'error';
  url.searchParams.delete('google');
  history.replaceState(history.state, '', url);
  return true;
}
