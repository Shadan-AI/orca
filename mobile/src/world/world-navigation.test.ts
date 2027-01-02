import { expect, it } from 'vitest'
import { worldDestination, accountImage } from './world-navigation'

it('separates the first-party stage from the world message bridge and login redirects', () => {
  const origin = 'https://cogniton.shadanai.com'
  expect(worldDestination(origin + '/world?mobile=1#mode=model')).toBe('world')
  expect(worldDestination(origin + '/workbench/3d/editor/world.html')).toBe('stage')
  expect(worldDestination(origin + '/workbench/3d/editor/other.html')).toBe('blocked')
  expect(worldDestination(origin + '/auth/login?return=%2Fworld')).toBe('login')
  expect(worldDestination(origin + '/workbench')).toBe('denied')
  for (const url of [
    origin + '.invalid/world',
    origin + '@example.com/world',
    'https://someone@cogniton.shadanai.com/world',
    'data:text/html,foo',
    'about:blank'
  ]) {
    expect(worldDestination(url)).toBe('blocked')
  }
  expect(accountImage('file:///private/avatar')).toBeUndefined()
  expect(accountImage('https://user:password@host/photo')).toBeUndefined()
})
