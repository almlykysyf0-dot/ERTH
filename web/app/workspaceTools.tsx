import { useState } from 'react'
import {
  AlignCenter,
  AlignRight,
  AlignLeft,
  Bold,
  Check,
  Columns2,
  Copy,
  Crop,
  Expand,
  Grid2X2,
  ImagePlus,
  Rows2,
  LayoutPanelLeft,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { Dialog, showError, useLang } from './common'
import { enclose, resizeBoard, outputSize, type Output, type Layout, emptyFrame } from './composition'
import { framed } from './frames'
import { validateSize } from './photoEngine'
import { type Scene, type Layer } from './surface'

export function CanvasSettings({
  doc,
  apply,
  close,
}: {
  doc: Scene
  apply: (next: Scene) => void
  close: () => void
}) {
  const { t } = useLang()
  const [size, set] = useState({ w: doc.w, h: doc.h })
  const [fit, mode] = useState<'expand' | 'contain' | 'cover'>('expand')
  const all = enclose(doc)
  const presets = [
    [1080, 1080, t('مربّع', 'Square')],
    [1080, 1350, t('منشور', 'Post')],
    [1080, 1920, t('قصة', 'Story')],
    [1920, 1080, 'Full HD'],
    [3840, 2160, '4K UHD'],
    [2160, 3840, t('4K عمودي', '4K portrait')],
  ] as const
  function save(scene: Scene) {
    try {
      validateSize(scene.w, scene.h)
      apply(scene)
      close()
    } catch (e) {
      showError(e)
    }
  }
  return (
    <Dialog title={t('مساحة العمل', 'Canvas size')} onClose={close}>
      <div className="desk-dims" dir="ltr">
        <label>
          {t('العرض', 'Width')}
          <input
            data-testid="board-width"
            type="number"
            min="1"
            max="8192"
            value={size.w || ''}
            onChange={(e) => set({ ...size, w: +e.target.value })}
          />
        </label>
        <span>×</span>
        <label>
          {t('الارتفاع', 'Height')}
          <input
            data-testid="board-height"
            type="number"
            min="1"
            max="8192"
            value={size.h || ''}
            onChange={(e) => set({ ...size, h: +e.target.value })}
          />
        </label>
        <span>px</span>
      </div>
      <div className="ps-grid desk-presets">
        {presets.map(([w, h, title]) => (
          <button
            key={title}
            onClick={() => set({ w, h })}
            data-testid={'board-' + w + '-' + h}
            aria-pressed={size.w === w && size.h === h}
          >
            <i style={{ aspectRatio: w + '/' + h, height: h > w ? 22 : 14 }} />
            <span>
              {title}
              <small dir="ltr">
                {w} × {h}
              </small>
            </span>
          </button>
        ))}
      </div>
      <label className="desk-fit">
        {t('موضع التصميم على اللوحة الجديدة', 'Placement on new canvas')}
        <select data-testid="board-fit" value={fit} onChange={(e) => mode(e.target.value as typeof fit)}>
          <option value="expand">{t('توسيط الطبقات بحجمها الحالي', 'Keep layer sizes and center')}</option>
          <option value="contain">{t('احتواء التصميم بالكامل', 'Fit whole design')}</option>
          <option value="cover">{t('ملء وقصّ الزائد', 'Fill and crop edges')}</option>
        </select>
      </label>
      <button
        className="btn primary"
        data-testid="resize-board"
        onClick={() => save(resizeBoard(doc, size.w, size.h, fit))}
      >
        <Check />
        {t('تطبيق المقاس', 'Apply size')}
      </button>
      <button
        className="btn"
        data-testid="enclose"
        onClick={() => save(all)}
        disabled={all.w === doc.w && all.h === doc.h}
      >
        <Expand />
        {t('توسيع اللوحة لتشمل العناصر', 'Expand to include all layers')}{' '}
        <bdi>
          {all.w} × {all.h}
        </bdi>
      </button>
    </Dialog>
  )
}

export function Resolution({
  doc,
  value,
  change,
}: {
  doc: Scene
  value: Output
  change: (n: Output) => void
}) {
  const { t } = useLang()
  const size = outputSize(doc, value)
  return (
    <div className="desk-resolution">
      <div>
        <strong>{t('دقّة التنزيل', 'Download resolution')}</strong>{' '}
        <bdi data-testid="export-size">
          {size.w} × {size.h} px
        </bdi>
      </div>
      <div className="ps-grid">
        {(['native', '2k', '4k'] as const).map((key, i) => (
          <button
            key={key}
            data-testid={'resolution-' + key}
            aria-pressed={key === value}
            onClick={() => change(key)}
          >
            {i === 0 ? t('اللوحة', 'Canvas') : key.toUpperCase()}
          </button>
        ))}
        <button
          data-testid="resolution-custom"
          aria-pressed={value.startsWith('px-')}
          onClick={() => change(`px-${Math.max(size.w, size.h)}`)}
        >
          {t('مخصص', 'Custom')}
        </button>
      </div>
      {value.startsWith('px-') && (
        <label className="row spread">
          {t('الضلع الأطول بالبكسل', 'Long edge in pixels')}
          <input
            type="number"
            dir="ltr"
            min={1}
            max={8192}
            data-testid="resolution-pixels"
            value={Number(value.slice(3)) || ''}
            onChange={(e) => change(`px-${Math.max(0, Math.floor(Number(e.target.value)))}`)}
          />
        </label>
      )}
      {value !== 'native' && (
        <small>
          {size.k > 1
            ? t(
                'تكبير مع حفظ النسبة. تعتمد تفاصيل الصور على دقة الأصل.',
                'Proportional upscale. Photo detail depends on source resolution.',
              )
            : t(
                'تبقى نسبة التصميم ومقاس اللوحة الأصلية محفوظين.',
                'Preserves the aspect ratio and editable canvas size.',
              )}
        </small>
      )}
    </div>
  )
}

export function LayoutButtons({ onLayout, active }: { onLayout: (layout: Layout) => void; active?: Layout }) {
  const { t } = useLang()
  return (
    <div className="desk-layout">
      {(
        [
          ['grid', Grid2X2, t('شبكة', 'Grid')],
          ['row', Columns2, t('أعمدة', 'Columns')],
          ['column', Rows2, t('صفوف', 'Rows')],
          ['feature', LayoutPanelLeft, t('بارز', 'Feature')],
        ] as const
      ).map(([id, Icon, name]) => (
        <button
          key={id}
          aria-pressed={active === id}
          data-testid={'layout-' + id}
          onClick={() => onLayout(id)}
        >
          <Icon />
          {name}
        </button>
      ))}
    </div>
  )
}

export function QuickBar({
  l,
  doc,
  edit,
  change,
  replace,
  fill,
  adjusting,
  adjust,
  duplicate,
  remove,
}: {
  l: Layer
  doc: Scene
  edit: () => void
  change: (patch: Partial<Layer>, key?: string) => void
  replace: () => void
  fill: () => void
  adjusting: boolean
  adjust: () => void
  duplicate: () => void
  remove: () => void
}) {
  const { t } = useLang()
  const isText = l.kind === 'text',
    hasFrame = framed(l)
  if (!isText && !hasFrame && l.kind !== 'photo') return null
  return (
    <div
      className="desk-quick"
      data-testid="selection-bar"
      role="toolbar"
      aria-label={t('خيارات العنصر', 'Selection tools')}
    >
      {isText ? (
        <>
          <button onClick={edit} data-testid="edit-selected-text">
            <Pencil />
            {t('تعديل النص', 'Edit text')}
          </button>
          <button
            title={t('عريض', 'Bold')}
            aria-pressed={l.weight > 400}
            data-testid="bold"
            onClick={() => change({ weight: l.weight > 400 ? 400 : 700 })}
          >
            <Bold />
          </button>
          {(
            [
              ['right', AlignRight, t('يمين', 'Right')],
              ['center', AlignCenter, t('وسط', 'Center')],
              ['left', AlignLeft, t('يسار', 'Left')],
            ] as const
          ).map(([key, Icon, label]) => (
            <button
              key={key}
              title={label}
              data-testid={'align-' + key}
              aria-pressed={(l.align || 'center') === key}
              onClick={() => change({ align: key })}
            >
              <Icon />
            </button>
          ))}
          <label title={t('اللون', 'Color')}>
            <input
              type="color"
              value={l.color}
              aria-label={t('لون النص', 'Text color')}
              onChange={(e) => change({ color: e.target.value }, 'font-color')}
            />
          </label>
        </>
      ) : (
        <>
          {(!hasFrame ||
            l.mask !== 'rect' ||
            l.w !== doc.w ||
            l.h !== doc.h ||
            l.x !== doc.w / 2 ||
            l.y !== doc.h / 2 ||
            l.fit !== 'cover' ||
            l.rotation !== 0 ||
            !!l.border) &&
            l.kind === 'photo' && (
              <button data-testid="fill-board" onClick={fill}>
                <Expand />
                {t('ملء اللوحة', 'Fill canvas')}
              </button>
            )}
          {hasFrame && l.kind === 'photo' && (
            <button data-testid="inline-adjust" aria-pressed={adjusting} onClick={adjust}>
              {adjusting ? <Check /> : <Crop />}
              {adjusting ? t('تم', 'Done') : t('ضبط الصورة', 'Adjust')}
            </button>
          )}
          {hasFrame && (
            <button onClick={replace} data-testid="inline-replace">
              <ImagePlus />
              {emptyFrame(l) ? t('إضافة صورة', 'Add photo') : t('استبدال', 'Replace')}
            </button>
          )}
          {adjusting && (
            <button
              title={t('توسيط الصورة', 'Reset photo')}
              onClick={() => change({ zoom: 100, panX: 0, panY: 0, fit: 'cover' })}
            >
              <RotateCcw />
            </button>
          )}
        </>
      )}
      {!adjusting && (
        <>
          <button title={t('تكرار', 'Duplicate')} onClick={duplicate} data-testid="inline-copy">
            <Copy />
          </button>
          <button
            title={t('حذف', 'Delete')}
            disabled={doc.layers.length === 1}
            data-testid="inline-delete"
            onClick={remove}
          >
            <Trash2 />
          </button>
        </>
      )}
    </div>
  )
}
