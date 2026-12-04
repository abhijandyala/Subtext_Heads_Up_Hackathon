import { describe, expect, it } from 'vitest'
import { redactGatewayUrl, withGatewayToken } from './gateway-url'

describe('gateway token (Rokid Step 3)', () => {
  it('leaves the URL exactly as it was without a token', () => {
    expect(withGatewayToken('ws://localhost:8787/session', undefined)).toBe('ws://localhost:8787/session')
    expect(withGatewayToken('ws://localhost:8787/session', '')).toBe('ws://localhost:8787/session')
    expect(withGatewayToken('ws://localhost:8787/session', '   ')).toBe('ws://localhost:8787/session')
    expect(withGatewayToken('ws://localhost:8787/session', null)).toBe('ws://localhost:8787/session')
  })

  it('appends the token as ?token=, keeping any query already there', () => {
    expect(withGatewayToken('wss://subtext.up.railway.app/session', 'abc')).toBe('wss://subtext.up.railway.app/session?token=abc')
    expect(withGatewayToken('ws://localhost:8787/session?x=1', 'abc')).toBe('ws://localhost:8787/session?x=1&token=abc')
  })

  it('encodes a token with URL-special characters', () => {
    const url = withGatewayToken('ws://localhost:8787/session', 'a+b/c=&d')
    expect(new URL(url).searchParams.get('token')).toBe('a+b/c=&d')
  })

  it('hides the token in anything logged or shown', () => {
    expect(redactGatewayUrl('wss://x.up.railway.app/session?token=abc&y=2')).toBe('wss://x.up.railway.app/session?token=…&y=2')
    expect(redactGatewayUrl('ws://localhost:8787/session')).toBe('ws://localhost:8787/session')
  })
})
