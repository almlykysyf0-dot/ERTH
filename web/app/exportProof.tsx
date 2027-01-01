import { useEffect, useRef } from 'react'
import { useLang } from './common'
export function ExportProof({
  canvas,
  format,
  name,
  matte,
  size,
  guest,
}: {
  canvas: HTMLCanvasElement | null
  format: string
  name: string
  matte: string
  size: { w: number; h: number }
  guest: boolean
}) {
  const preview = useRef<HTMLCanvasElement>(null)
  const { t } = useLang()
  useEffect(() => {
    if (!preview.current || !canvas) return
    const k = Math.min(1, 960 / Math.max(canvas.width, canvas.height))
    const c = preview.current
    c.width = Math.max(1, Math.round(canvas.width * k))
    c.height = Math.max(1, Math.round(canvas.height * k))
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, c.width, c.height)
  }, [canvas])
  const hints: Record<string, string> = {
    png: t(
      'شفافية كاملة وضغط بلا فقد. مناسب للتصاميم والشعارات.',
      'Lossless with transparency. For graphics and logos.',
    ),
    jpg: t(
      'ملف خفيف للصور الفوتوغرافية. اختر لونًا لملء الشفافية.',
      'Compact photos. Pick a fill for transparent areas.',
    ),
    webp: t('صورة مضغوطة للويب تدعم الشفافية.', 'Compressed for the web with transparency.'),
    pdf: t('صفحة واحدة تضم التصميم كصورة مسطّحة.', 'A single page with a flattened image.'),
    bmp: t('صورة نقطية غير مضغوطة. حجم الملف كبير.', 'Uncompressed bitmap with a large file size.'),
    tiff: t(
      'صورة بضغط بلا فقد وشفافية، مناسبة للأرشفة.',
      'Lossless compression with transparency for archiving.',
    ),
  }
  return (
    <aside className="delivery-proof">
      <div>
        <canvas
          ref={preview}
          style={{
            backgroundColor: matte || undefined,
            width: 'min(100cqw, ' + (100 * (canvas?.width || 1)) / (canvas?.height || 1) + 'cqh)',
          }}
          aria-label={t('معاينة التصميم', 'Design preview')}
        />
      </div>
      <strong>
        <bdi>{name}</bdi>
      </strong>
      <bdi dir="ltr">
        {format.toUpperCase()} · {size.w} × {size.h} px
      </bdi>
      <small>{hints[format]}</small>
      {guest && (
        <small>
          {t(
            'ملفات الضيف مؤقتة لسبعة أيام. احتفظ بنسخة على جهازك.',
            'Guest files expire in seven days. Keep a local copy.',
          )}
        </small>
      )}
    </aside>
  )
}
