import { describe, it, expect } from 'vitest'
import { runtimeProfile, smsToken } from './world-api'
import { assertMobilePairingOffer } from '../pairing/mobile-pairing-offer-scope'
import { decodePairingUrl } from '../pairing/pairing'

const id = '2175e893-0b00-4fa8-8001-dafc00710587'
const scope = 'b'.repeat(64)
const device = { nodeId: 'demo', name: 'Example', enabled: true, online: true }
function offer(kind: string) {
  const data = {
    v: 2,
    scope: kind,
    deviceToken: 'demo',
    publicKeyB64: 'test',
    endpoint: 'ws://127.0.0.1:8080'
  }
  return 'orca://pair?code=' + Buffer.from(JSON.stringify(data)).toString('base64url')
}
describe('Cogniton session boundaries', () => {
  it('dials only the gateway path of an authenticated runtime lease', () => {
    const pairing = offer('runtime')
    const host = runtimeProfile({ id, scope, pairing }, device)
    expect(host.endpoint).toBe('wss://cogniton.shadanai.com/ws/orca/' + id)
    expect(() => assertMobilePairingOffer(decodePairingUrl(pairing)!)).toThrow()
    expect(() => runtimeProfile({ id, scope, pairing: offer('mobile') }, device)).toThrow()
    expect(() => runtimeProfile({ id: id + '?next=x', scope, pairing }, device)).toThrow()
  })
  it('only accepts the app login flow returning to the World callback', () => {
    const form =
      '<form id="sms-form" action="/auth/login/sms/app/complete"><input name="redirect" value="/auth/oauth/authorize?state=xyz&amp;redirect_uri=https%3A%2F%2Fcogniton.shadanai.com%2Fauth%2Fcallback"><input name="_csrf" value="abcdefghijklmnopqrstuvw"></form>'
    expect(smsToken(form).redirect).toContain('&redirect_uri=')
    expect(() =>
      smsToken(form.replace('cogniton.shadanai.com', 'cogniton.shadanai.com.example.org'))
    ).toThrow()
    expect(() => smsToken(form.replace('app/complete', 'bind/complete'))).toThrow()
  })
})
