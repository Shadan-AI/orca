import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { FileContent } from '../loading/editor-panel-content-types'
import { ExternalFileChangeBanner } from '../external-changes/ExternalFileChangeBanner'
import { isEditorWritableView } from '../save/queue/editor-save-writer-view'
import { ImageViewer, OfficePreview } from '../editor-lazy-views'

export function EditorDocumentPreview({
  activeFile,
  fileContent,
  reloadContent,
  viewStateScopeId,
  pdfPreferenceKey,
  pdfViewStateKey,
  isVisible
}: {
  activeFile: OpenFile
  fileContent: FileContent
  reloadContent: (file: OpenFile) => void
  viewStateScopeId: string
  pdfPreferenceKey: string
  pdfViewStateKey: string
  isVisible: boolean
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {activeFile.externalMutation === 'changed' && (
        <ExternalFileChangeBanner
          file={activeFile}
          currentContent=""
          reloadContent={reloadContent}
          binary
        />
      )}
      {fileContent.isImage ? (
        <div className="min-h-0 flex-1">
          <ImageViewer
            content={fileContent.content}
            src={fileContent.mediaUrl}
            byteSize={fileContent.size}
            filePath={activeFile.filePath}
            mimeType={fileContent.mimeType}
            preferenceKey={pdfPreferenceKey}
            scrollCacheKey={pdfViewStateKey}
            focusPane={{ file: activeFile, viewStateId: viewStateScopeId }}
            editFileId={isEditorWritableView(activeFile) ? activeFile.id : null}
          />
        </div>
      ) : isVisible && fileContent.byteSource ? (
        <OfficePreview
          key={activeFile.id}
          fileId={activeFile.id}
          viewStateId={viewStateScopeId}
          path={activeFile.filePath}
          source={fileContent.byteSource}
        />
      ) : null}
    </div>
  )
}
