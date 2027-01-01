export const worldEntry =
  'https://cogniton.shadanai.com/auth/login?return=%2Fworld%23mode%3Dprofessional%26camera%3Dspace'

export function allowsWorldNavigation(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) {
      return false
    }
    return (
      url.origin === 'https://cogniton.shadanai.com' ||
      (url.origin === 'https://auth.service.thinkgs.cn' && url.pathname.startsWith('/auth/'))
    )
  } catch {
    return false
  }
}
