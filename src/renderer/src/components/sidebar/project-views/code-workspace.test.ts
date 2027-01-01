import { locateWorkspaceFile } from './workspace-location'
import { expect, test } from 'vitest'
import { parseWorkspaceFile } from './code-workspace'

test('folder identity is resolved against the host file location, preserving the first alias and order', () => {
  expect(
    parseWorkspaceFile(
      `\uFEFF{ // folders only
    "folders":[{"name":"Web","path":"."},{"path":"../world"},{"path":"../orca"},],
    "tasks":{"version":"2.0.0"}
  }`,
      '/dev/world'
    )
  ).toEqual([
    { name: 'Web', path: '/dev/world' },
    { name: 'orca', path: '/dev/orca' }
  ])
  expect(parseWorkspaceFile('{"folders":[{"path":"../../x"}]}', 'D:\\work')).toEqual([
    { name: 'x', path: 'D:\\x' }
  ])
  expect(() => parseWorkspaceFile('{"folders":[{"path":"."}]}', '')).toThrow()
  expect(() => parseWorkspaceFile('{"folders":[{"path":"file:///other"}]}', '/dev')).toThrow()
})

test('a relative workspace requires a unique host location and resolves siblings from there', async () => {
  const file = 'world.code-workspace'
  const text = '{"folders":[{"path":"../source/app"},{"path":"../assets/stage"}]}'
  const browse = async (path: string) => {
    const entries =
      path === '~'
        ? [{ name: 'workspace', isDirectory: true }]
        : [{ name: file, isDirectory: false }]
    return {
      resolvedPath: path === '~' ? '/home/user' : path,
      pathFlavor: 'posix' as const,
      entries
    }
  }
  const [base] = await locateWorkspaceFile(file, text, browse, [])
  expect(base).toBe('/home/user/workspace')
  expect(parseWorkspaceFile(text, base).map((f) => f.path)).toEqual([
    '/home/user/source/app',
    '/home/user/assets/stage'
  ])
  expect(await locateWorkspaceFile(file, text, browse, ['/home/user/another'])).toEqual([
    '/home/user/workspace',
    '/home/user/another'
  ])
})
