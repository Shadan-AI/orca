import {
  mapWithConcurrency,
  mapWithConcurrencyUntilFailure
} from '../../../../../shared/concurrency/map-with-concurrency'
import { joinHostBrowsePath } from '../../../../../shared/file-access/host-browse-paths'
import { getRelativePathInsideRoot } from '@/lib/path'
import { parseWorkspaceFile } from './code-workspace'

type Listing = {
  resolvedPath: string
  pathFlavor: 'posix' | 'win32'
  entries: readonly { name: string; isDirectory: boolean; isSymlink?: boolean }[]
}
type Browse = (path: string) => Promise<Listing>

// A browser File omits the enclosing directory. Look for the file on the selected
// device, without walking its filesystem or interpreting a filename as a path.
export async function locateWorkspaceFile(
  filename: string,
  text: string,
  browse: Browse,
  knownPaths: readonly string[]
): Promise<string[]> {
  const home = await browse('~')
  const directories = home.entries
    .filter(
      (e) =>
        e.isDirectory &&
        !e.isSymlink &&
        /^(?:workspaces?|projects?|code|dev|src|development|工作区|项目|开发)$/iu.test(e.name)
    )
    .map((e) => joinHostBrowsePath(home.resolvedPath, e.name, home.pathFlavor))
  const candidates = new Set([
    ...directories,
    ...knownPaths.filter((path) => getRelativePathInsideRoot(path, home.resolvedPath)).slice(0, 6)
  ])
  candidates.delete(home.resolvedPath)
  const containsFile = (listing: Listing) =>
    listing.entries.some((e) => !e.isDirectory && e.name.normalize() === filename.normalize())
  const matches = await mapWithConcurrency([...candidates], 3, async (path) => {
    try {
      const dir = await browse(path)
      return containsFile(dir) ? dir.resolvedPath : null
    } catch {
      // One inaccessible folder should not prevent manual selection.
      return null
    }
  })
  if (containsFile(home)) {
    matches.unshift(home.resolvedPath)
  }
  const locations = [...new Set(matches.filter((path): path is string => !!path))]
  if (locations.length !== 1) {
    return locations
  }
  const base = locations[0]
  const folders = parseWorkspaceFile(text, base)
  // Explicit confirmation handles paths outside the user's home. Don't probe them on selection.
  if (
    folders.some(
      (f) => f.path !== home.resolvedPath && !getRelativePathInsideRoot(f.path, home.resolvedPath)
    )
  ) {
    return []
  }
  await mapWithConcurrencyUntilFailure(folders, 4, async (folder) => {
    await browse(folder.path)
  })
  return locations
}
