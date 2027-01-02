export const worldOrigin = 'https://cogniton.shadanai.com'

export function worldDestination(raw: string) {
  try {
    const url = new URL(raw)
    if (url.origin !== worldOrigin || url.username || url.password) {
      return 'blocked'
    }
    switch (url.pathname) {
      case '/world':
      case '/world/':
        return 'world'
      case '/workbench/3d/editor/world.html':
        return 'stage'
      case '/auth/login':
        return 'login'
      case '/workbench':
      case '/workbench/':
        return 'denied'
    }
  } catch {
    return 'blocked'
  }
  return 'blocked'
}

export function accountImage(raw?: string | null) {
  if (!raw || raw.length > 2048) {
    return
  }
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' && !url.username && !url.password) {
      return url.href
    }
  } catch {
    return
  }
}
