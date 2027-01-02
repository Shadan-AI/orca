import * as z from 'zod'
import type { AppUpdateSource } from './app-update-source'
import { isNewerReleaseVersion } from './app-update-source'

const origin = 'https://cogniton.shadanai.com'
export const worldPackage = 'com.shadanai.cogniton.world'

const manifest = z
  .object({
    packageName: z.literal(worldPackage),
    version: z.string().regex(/^[0-9]{1,8}\.[0-9]{1,8}\.[0-9]{1,8}$/),
    versionCode: z.number().int().positive().max(2100000000),
    bytes: z.number().int().positive().max(536870912),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    notes: z.array(z.string().trim().min(1).max(180)).min(1).max(6)
  })
  .strict()

export type WorldManifest = z.infer<typeof manifest>

export function createWorldUpdateSource(build: number, request: typeof fetch): AppUpdateSource {
  return {
    async check(installed, signal) {
      const url = origin + '/help/releases/android-latest.json?t=' + Date.now()
      const response = await request(url, {
        signal,
        credentials: 'omit',
        redirect: 'error',
        headers: { 'Cache-Control': 'no-cache' }
      })
      if (!response.ok || (response.url && response.url !== url)) {
        throw new Error('Android update service unavailable')
      }
      const apk = manifest.parse(await response.json())
      if (
        !build ||
        apk.versionCode <= build ||
        (apk.version !== installed && !isNewerReleaseVersion(apk.version, installed))
      ) {
        return { kind: 'current' }
      }
      return {
        kind: 'available',
        version: apk.version,
        url: origin + '/help/downloads/Cogniton-World-' + apk.version + '.apk',
        apk
      }
    }
  }
}
