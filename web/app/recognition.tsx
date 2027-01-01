import { useRef, useState, type PointerEvent as P } from 'react'
import { ScanText, Copy, LoaderCircle, Scan, X } from 'lucide-react'
import { api, notify, showError, useLang } from './common'
import {
  nearest,
  span,
  relocate,
  selectedText,
  type Reading,
  type Rect,
  type SelectionProps,
} from './ocrSelection'
export type { Reading, Rect, WordSelection } from './ocrSelection'

export function WordMap({ result, active, select }: SelectionProps & { result: Reading }) {
  const { t } = useLang()
  const pointer = useRef<{ id: number; anchor: number; end: number } | null>(null)
  const [low, high] = span(active)
  function hit(e: P<HTMLDivElement>, limit: number) {
    const rect = e.currentTarget.getBoundingClientRect()
    const scaleX = result.width / rect.width,
      scaleY = result.height / rect.height
    return nearest(
      result.words,
      (e.clientX - rect.left) * scaleX,
      (e.clientY - rect.top) * scaleY,
      scaleX,
      scaleY,
      limit,
    )
  }
  function extend(e: P<HTMLDivElement>) {
    const p = pointer.current
    if (!p || e.pointerId !== p.id) return
    const i = hit(e, Infinity)
    if (i >= 0 && i !== p.end) {
      p.end = i
      select({ anchor: p.anchor, end: i })
    }
  }
  return (
    <div
      className="word-map"
      role="group"
      aria-label={t('تحديد النص من الصورة', 'Select text in the image')}
      tabIndex={0}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.focus({ preventScroll: true })
        const i = hit(e, e.pointerType === 'touch' ? 12 : 5)
        if (i < 0) {
          select(null)
          return
        }
        const anchor = e.shiftKey && active ? active.anchor : i
        pointer.current = { anchor, id: e.pointerId, end: i }
        e.currentTarget.setPointerCapture(e.pointerId)
        select({ anchor, end: i })
      }}
      onPointerMove={extend}
      onPointerUp={(e) => {
        extend(e)
        pointer.current = null
      }}
      onLostPointerCapture={() => {
        pointer.current = null
      }}
      onPointerCancel={() => {
        pointer.current = null
      }}
      onKeyDown={(e) => {
        const cmd = e.ctrlKey || e.metaKey
        const focused = (e.target as HTMLElement).dataset.word
        const index = focused !== undefined ? Number(focused) : (active?.end ?? 0)
        if (cmd && e.code === 'KeyC' && active) {
          e.preventDefault()
          e.stopPropagation()
          void copyWords(selectedText(result, active), t('نُسخ التحديد', 'Selection copied'))
        } else if (cmd && e.code === 'KeyA') {
          e.preventDefault()
          e.stopPropagation()
          select({ anchor: 0, end: result.words.length - 1 })
        } else if (e.key === 'Escape' && active) {
          e.preventDefault()
          e.stopPropagation()
          select(null)
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          e.stopPropagation()
          const next = Math.max(
            0,
            Math.min(result.words.length - 1, index + (e.key === 'ArrowRight' ? 1 : -1)),
          )
          select({
            anchor: e.shiftKey && active ? active.anchor : next,
            end: next,
          })
          e.currentTarget.querySelector<HTMLElement>('[data-word="' + next + '"]')?.focus()
        }
      }}
    >
      {result.words.map(({ word, box }, i) => (
        <button
          key={i}
          type="button"
          aria-pressed={i >= low && i <= high}
          title={word}
          aria-label={word}
          data-word={i}
          tabIndex={i === (active?.end ?? 0) ? 0 : -1}
          onClick={(e) => {
            if (!e.detail)
              select({
                anchor: e.shiftKey && active ? active.anchor : i,
                end: i,
              })
          }}
          style={{
            left: (100 * box.x0) / result.width + '%',
            top: (100 * box.y0) / result.height + '%',
            width: (100 * (box.x1 - box.x0)) / result.width + '%',
            height: (100 * (box.y1 - box.y0)) / result.height + '%',
          }}
        />
      ))}
    </div>
  )
}

export function RegionPicker({ box, change }: { box: Rect | null; change: (r: Rect | null) => void }) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
  const pos = (e: P<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)),
      y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)),
    }
  }
  function update(e: P<HTMLDivElement>) {
    const a = start.current
    if (!a || a.id !== e.pointerId) return
    const p = pos(e)
    const next = {
      x0: Math.min(a.x, p.x),
      x1: Math.max(a.x, p.x),
      y0: Math.min(a.y, p.y),
      y1: Math.max(a.y, p.y),
    }
    const b = e.currentTarget.getBoundingClientRect()
    change((next.x1 - next.x0) * b.width >= 4 && (next.y1 - next.y0) * b.height >= 4 ? next : null)
  }
  return (
    <div
      className="read-region"
      data-testid="read-region"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        start.current = { id: e.pointerId, ...pos(e) }
        e.currentTarget.setPointerCapture(e.pointerId)
        change(null)
      }}
      onPointerMove={update}
      onPointerUp={(e) => {
        update(e)
        start.current = null
      }}
      onPointerCancel={() => {
        start.current = null
        change(null)
      }}
      onLostPointerCapture={() => {
        start.current = null
      }}
    >
      {box && (
        <span
          style={{
            left: box.x0 * 100 + '%',
            top: box.y0 * 100 + '%',
            width: (box.x1 - box.x0) * 100 + '%',
            height: (box.y1 - box.y0) * 100 + '%',
          }}
        />
      )}
    </div>
  )
}

export async function copyWords(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    notify(done)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    if (copied) notify(done)
    else showError(Error('denied'))
  }
}
export async function readCanvas(canvas: HTMLCanvasElement, id: string, box?: Rect | null): Promise<Reading> {
  const { width, height } = canvas
  const region = box && {
    x0: Math.floor(box.x0 * width),
    x1: Math.ceil(box.x1 * width),
    y0: Math.floor(box.y0 * height),
    y1: Math.ceil(box.y1 * height),
  }
  const pad = 12
  let source = canvas
  if (region) {
    const w = region.x1 - region.x0,
      h = region.y1 - region.y0
    if (w < 6 || h < 5) throw Error('unreadable')
    source = document.createElement('canvas')
    source.width = w + pad * 2
    source.height = h + pad * 2
    const ctx = source.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, source.width, source.height)
    ctx.drawImage(canvas, region.x0, region.y0, w, h, pad, pad, w, h)
  }
  const blob = await new Promise<Blob>((ok, fail) =>
    source.toBlob((b) => (b ? ok(b) : fail(Error('invalid'))), 'image/png'),
  )
  const body = new FormData()
  body.append('file', blob, 'read.png')
  const data = await api('photo/' + id + '/ocr', 'POST', body)
  return region ? relocate(data, region, width, height, pad) : data
}
function WordReview({
  result,
  index,
  correct,
}: {
  result: Reading
  index: number
  correct: (result: Reading) => void
}) {
  const { t } = useLang()
  const [draft, edit] = useState(result.words[index].word)
  const [opened, toggle] = useState(false)
  function save(replacement: string) {
    const words = replacement
      ? result.words.map((word, i) => (i === index ? { ...word, word: replacement } : word))
      : result.words.filter((_, i) => i !== index)
    correct({
      ...result,
      words,
      text: selectedText({ ...result, words }, { anchor: 0, end: words.length - 1 }),
    })
    toggle(false)
  }
  return (
    <div className="read-review">
      {opened ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (draft.trim()) save(draft.trim())
          }}
        >
          <label>
            {t('تصحيح النص المنسوخ فقط', 'Correct copied text only')}
            <input
              data-testid="correct-word"
              autoFocus
              maxLength={130}
              dir="auto"
              value={draft}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <div className="row">
            <button className="btn small primary" disabled={!draft.trim()} data-testid="confirm-word">
              {t('اعتماد', 'Apply')}
            </button>
            <button type="button" className="btn small" onClick={() => toggle(false)}>
              {t('إلغاء', 'Cancel')}
            </button>
          </div>
        </form>
      ) : (
        <div className="row">
          <button type="button" className="textlink" data-testid="edit-word" onClick={() => toggle(true)}>
            {t('تصحيح الكلمة', 'Correct word')}
          </button>
          <button type="button" className="textlink" data-testid="exclude-word" onClick={() => save('')}>
            {t('استبعاد من النص', 'Exclude word')}
          </button>
        </div>
      )}
    </div>
  )
}
export function ReadingPanel({
  result,
  active,
  select,
  scan,
  busy,
  region,
  chooseRegion,
  correct,
  restore,
  ready,
}: SelectionProps & {
  result?: Reading
  scan?: () => Promise<void>
  busy?: boolean
  region?: boolean
  chooseRegion?: (enable: boolean) => void
  correct?: (result: Reading) => void
  restore?: () => void
  ready?: boolean
}) {
  const { t } = useLang()
  const [loading, wait] = useState(false)
  const text = result && selectedText(result, active)
  return (
    <>
      {scan && (
        <>
          <button
            disabled={loading || busy || (region && !ready)}
            className="btn primary"
            data-testid="scan-text"
            onClick={async () => {
              wait(true)
              try {
                await scan()
              } catch (e) {
                showError(e)
              } finally {
                wait(false)
              }
            }}
          >
            {loading ? <LoaderCircle className="spin" /> : <ScanText />}
            {loading
              ? t('جارٍ القراءة…', 'Reading…')
              : region
                ? t('استخراج من التحديد', 'Read selected area')
                : t('استخراج النص', 'Extract text')}
          </button>
          {chooseRegion && (
            <button
              className="btn small"
              type="button"
              aria-pressed={!!region}
              data-testid="read-area"
              disabled={loading || busy}
              onClick={() => chooseRegion(!region)}
            >
              {region ? <X /> : <Scan />}
              {region ? t('إلغاء تحديد المنطقة', 'Cancel region') : t('تحديد منطقة للقراءة', 'Read a region')}
            </button>
          )}
          <p>
            {region
              ? t(
                  'اسحب حول النص المطلوب على الصورة، ثم اضغط استخراج من التحديد.',
                  'Drag a rectangle around the text, then choose Read selected area.',
                )
              : t(
                  'تُعرض الكلمات الواضحة فقط. حدّد منطقة صغيرة لقراءة الكلمات الدقيقة.',
                  'Only clear words are shown. Select a region to read small print.',
                )}
          </p>
        </>
      )}
      {result && !region && (
        <div className="read-result">
          <small>
            {t(
              'اضغط كلمة أو اسحب فوق عدة كلمات على الصورة، ثم اضغط نسخ التحديد أو Ctrl+C.',
              'Click or drag across words on the image, then use Copy selection or Ctrl+C.',
            )}
          </small>
          {text && (
            <div className="read-selection">
              <p dir="auto" data-testid="read-selection" aria-live="polite">
                {text}
              </p>
              <button
                type="button"
                className="btn small"
                data-testid="copy-word"
                onClick={() => copyWords(text, t('نُسخ التحديد', 'Selection copied'))}
              >
                <Copy />
                {t('نسخ التحديد', 'Copy selection')}
              </button>
              <button
                type="button"
                aria-label={t('إلغاء التحديد', 'Clear selection')}
                className="clear-reading"
                onClick={() => select(null)}
              >
                <X />
              </button>
              {correct && active && active.end === active.anchor && (
                <WordReview key={active.end + text} result={result} index={active.end} correct={correct} />
              )}
            </div>
          )}
          {restore && (
            <button data-testid="restore-reading" className="textlink" onClick={restore}>
              {t('استعادة القراءة الأصلية', 'Restore original reading')}
            </button>
          )}
          <textarea
            readOnly
            dir="auto"
            aria-label={t('النص المستخرج', 'Recognized text')}
            rows={6}
            value={result.text}
          />
          <button
            className="btn small"
            data-testid="copy-all"
            onClick={() => copyWords(result.text, t('نُسخ النص كاملًا', 'Text copied'))}
          >
            <Copy />
            {t('نسخ الكل', 'Copy all')}
          </button>
          <small>
            {t('ثقة القراءة الأصلية', 'Original reading confidence')} {Math.round(result.confidence)}% ·{' '}
            {t('راجع النص قبل اعتماده', 'Review before use')}
          </small>
        </div>
      )}
    </>
  )
}
