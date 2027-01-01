import { sourceImage } from '../../../../shared/frame-runtime/render.mjs'
import { useState, useEffect, type ReactNode } from 'react'
import { type SourceFormat, sourceFormats } from '../../../../shared/frame-runtime/formats.mjs'
import { useMermaidDiagramExpand } from '@/components/editor/diagrams/use-mermaid-diagram-expand'
import { rememberMermaidDiagramSize } from '@/components/editor/diagrams/mermaid-diagram-size-cache'
import { bumpMermaidViewEpoch } from '@/components/editor/diagrams/mermaid-view-epoch'

export function SourceDiagram({
  format,
  text,
  fallback,
  className
}: {
  format: SourceFormat
  text: string
  fallback: ReactNode
  className: string
}): React.JSX.Element {
  const [image, setImage] = useState<{ width: number; height: number; src: string }>()
  const expand = useMermaidDiagramExpand()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void sourceImage({ format, text }, signal)
      .then(async (url) => {
        const img = new Image()
        img.src = url
        await img.decode()
        if (signal.aborted) {
          return
        }
        if (format === 'mermaid') {
          rememberMermaidDiagramSize(text, { width: img.width, height: img.height })
        }
        setImage({ width: img.width, height: img.height, src: url })
        bumpMermaidViewEpoch()
      })
      .catch(() => {
        /* Keep the copyable source on invalid or unsupported input. */
      })
    return () => controller.abort()
  }, [format, text])
  if (!image) {
    return <>{fallback}</>
  }
  const { width, height, src } = image
  function open(): void {
    // Only numeric dimensions and a base64 image enter the existing zoom viewer.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${
      height
    }" viewBox="0 0 ${width} ${height}"><image width="${width}" height="${height}" href="${
      src
    }"/></svg>`
    expand({ svg })
  }
  return (
    <div className={className}>
      <button type="button" className="mermaid-block max-w-full cursor-zoom-in" onClick={open}>
        <img alt={sourceFormats[format].label} src={src} className="max-w-full" />
      </button>
    </div>
  )
}
