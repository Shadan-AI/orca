import {
  hasActiveWorkspaceFileDragToken,
  issueWorkspaceFileDragToken
} from './workspace-file-drag-session'
import {
  hasWorkspaceFileDragType,
  readWorkspaceFileDragPaths,
  WORKSPACE_FILE_PATH_MIME,
  writeWorkspaceFileDragSource,
  type WorkspaceFileDragSource
} from './workspace-file-drag'

// A project root can be referenced in a chat but must never become a file move.
const PROJECT_FOLDER_MIME = 'application/x-orca-project-folder-reference'

export function writeProjectFolderDrag(
  transfer: Pick<DataTransfer, 'setData' | 'effectAllowed'>,
  path: string,
  source: WorkspaceFileDragSource
): void {
  issueWorkspaceFileDragToken()
  writeWorkspaceFileDragSource(transfer, source)
  transfer.setData(PROJECT_FOLDER_MIME, path)
  transfer.effectAllowed = 'copy'
}

export function hasChatFileDragType(transfer: Pick<DataTransfer, 'types'>): boolean {
  return (
    hasWorkspaceFileDragType(transfer) ||
    (hasActiveWorkspaceFileDragToken() && transfer.types.includes(PROJECT_FOLDER_MIME))
  )
}

export function isProjectFolderDrag(transfer: Pick<DataTransfer, 'types'>): boolean {
  return transfer.types.includes(PROJECT_FOLDER_MIME)
}

export function readChatFileDragPaths(transfer: Pick<DataTransfer, 'types' | 'getData'>) {
  const root = isProjectFolderDrag(transfer)
  return readWorkspaceFileDragPaths(
    {
      getData: (type) =>
        transfer.getData(root && type === WORKSPACE_FILE_PATH_MIME ? PROJECT_FOLDER_MIME : type)
    },
    { collapseDescendantsForMove: false }
  )
}
