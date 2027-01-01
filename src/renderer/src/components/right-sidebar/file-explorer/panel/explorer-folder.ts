import { createContext, useContext, useMemo } from 'react'
import { appStoreActions } from '@/store/actions'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export const ExplorerFolder = createContext<{
  source: Worktree
  placementWorkspaceId: string
  host: ExecutionHostId
} | null>(null)

// Keep the real file owner for reads, edits and saves. Only the editor view is placed elsewhere.
export function useExplorerOpenFile(): typeof appStoreActions.openFile {
  const folder = useContext(ExplorerFolder)
  return useMemo(() => {
    const open = appStoreActions.openFile
    if (!folder || folder.source.id === folder.placementWorkspaceId) {
      return open
    }
    return (file, options) =>
      open(
        file,
        file.worktreeId === folder.source.id
          ? {
              ...options,
              placementWorkspaceId: folder.placementWorkspaceId,
              executionHostId: folder.host
            }
          : options
      )
  }, [folder])
}
