// Rokid Step 3: the speech service's optional access token (its SUBTEXT_TOKEN).
// A browser WebSocket can't send headers, so the token rides on the URL as `?token=`.
// No token: the URL is returned unchanged, exactly as before.

/** The gateway URL with `token` appended as `?token=`, or unchanged when there's no token. */
export function withGatewayToken(url: string, token: string | null | undefined): string {
  const t = token?.trim()
  if (!t) return url
  const u = new URL(url)
  u.searchParams.set('token', t)
  return u.toString()
}

/** The URL with any token value hidden, for logs and on-screen messages. */
export function redactGatewayUrl(url: string): string {
  return url.replace(/([?&]token=)[^&#]*/gi, '$1…')
}
