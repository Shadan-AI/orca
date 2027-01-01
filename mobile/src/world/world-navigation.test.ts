import { describe, expect, it } from 'vitest'
import { allowsWorldNavigation, worldEntry } from './world-navigation'

describe('World workspace navigation', () => {
  it('starts at World SSO and returns to the current account’s workbench', () => {
    expect(allowsWorldNavigation(worldEntry)).toBe(true)
    expect(new URL(worldEntry).searchParams.get('return')).toBe(
      '/world#mode=professional&camera=space'
    )
    expect(
      allowsWorldNavigation('https://auth.service.thinkgs.cn/auth/login/sms/app/complete')
    ).toBe(true)
    expect(allowsWorldNavigation('https://cogniton.shadanai.com/auth/callback?code=test')).toBe(
      true
    )
  })

  it.each([
    'https://cogniton.shadanai.com.example.org/world',
    'https://auth.service.thinkgs.cn/auth/../other',
    'https://auth.service.thinkgs.cn/other',
    'https://cogniton.shadanai.com:8443/',
    'https://user@cogniton.shadanai.com/',
    'https://cogniton.shadanai.com@example.org/',
    'https://cogniton.shadanai.com@attacker.example/',
    'http://cogniton.shadanai.com/',
    'intent://example',
    'file:///tmp/world',
    'javascript:alert(1)',
    'not a URL'
  ])('keeps the workspace closed to %s', (url) => {
    expect(allowsWorldNavigation(url)).toBe(false)
  })
})
