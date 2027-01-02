import { expect, it } from 'vitest'
import { createWorldUpdateSource, worldPackage } from './world-update-source'

const valid = {
  packageName: worldPackage,
  version: '0.0.81',
  versionCode: 46,
  bytes: 100,
  sha256: 'a'.repeat(64),
  notes: ['A new feature']
}
function check(patch: Record<string, unknown>, build = 45) {
  return createWorldUpdateSource(build, async (url) => {
    expect(String(url)).toMatch(
      /^https:\/\/cogniton\.shadanai\.com\/help\/releases\/android-latest\.json\?t=/
    )
    return Response.json({ ...valid, ...patch })
  }).check('0.0.80', new AbortController().signal)
}

it('offers only a newer build, including a same-version rebuild', async () => {
  expect(await check({})).toMatchObject({
    kind: 'available',
    apk: valid,
    url: 'https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.81.apk'
  })
  expect(await check({ version: '0.0.80' })).toMatchObject({ kind: 'available' })
  expect(await check({ version: '0.0.79' })).toEqual({ kind: 'current' })
  expect(await check({}, 46)).toEqual({ kind: 'current' })
  expect(await check({}, 47)).toEqual({ kind: 'current' })
})
it.each([
  { packageName: 'other' },
  { url: 'https://example.com' },
  { version: '../apk' },
  { sha256: 'bad' },
  { bytes: -1 },
  { bytes: 536870913 },
  { versionCode: 1.2 },
  { notes: [] }
])('rejects malformed release %o', async (patch) => {
  await expect(check(patch)).rejects.toThrow()
})
