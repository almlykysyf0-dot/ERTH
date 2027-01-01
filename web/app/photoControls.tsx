import React, { useState } from 'react'
import {
  RotateCw,
  RotateCcw,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  LockOpen,
  Maximize,
  Move,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  ChevronUp,
  ChevronDown,
  Type,
  Layers,
  Image as Picture,
  Brush,
  PenLine,
  Eraser,
  RectangleHorizontal,
  Circle,
  Undo2,
  Minus,
  Copy,
  ScanLine,
  Check,
  ImagePlus,
  SlidersHorizontal,
  Scissors,
  Crop,
  Palette,
  Wallpaper,
  Frame,
  ScanText,
  Square,
  Smartphone,
  Heart,
  Star,
  Diamond,
  PanelTop,
  RectangleVertical,
} from 'lucide-react'
import { useLang, showError, type T, type Any } from './common'
import {
  defaults,
  layer,
  rotated,
  resized,
  cropped,
  studioBackdrops,
  type Layer,
  type Scene,
  type Stroke,
} from './surface'
import { FontPicker, Presets, UserBackgrounds } from './presets'
import { WandSparkles, SplitSquareHorizontal } from 'lucide-react'
import { type Cache } from './surface'
import { validateSize, stageProduct } from './photoEngine'
import { applyFrame, framed, type Mask, type Fit } from './frames'
import { frame, textChange, fontPixels } from './surface'
import { addGrid, emptyFrame, layoutPhotos, type Layout } from './composition'
import { LayoutButtons } from './workspaceTools'
export const tools = (t: T) =>
  [
    ['restore', t('ترميم الصور', 'Restore'), WandSparkles],
    ['back', t('الخلفيات', 'Backdrops'), Wallpaper],
    ['cut', t('إزالة الخلفية', 'Cutout'), Scissors],
    ['move', t('تحريك وتحويل', 'Transform'), Move],
    ['frames', t('الإطارات', 'Frames'), Frame],
    ['ocr', t('استخراج نص', 'Read text'), ScanText],
    ['draw', t('الرسم', 'Draw'), Brush],
    ['text', t('النص', 'Text'), Type],
    ['crop', t('قصّ وحجم', 'Crop & size'), Crop],
    ['pixel', t('البكسل', 'Pixels'), SlidersHorizontal],
    ['filter', t('الفلاتر', 'Filters'), Palette],
    ['merge', t('دمج الصور', 'Blend'), Layers],
  ] as const
export type Tool = ReturnType<typeof tools>[number][0]
export type Box = { x: number; y: number; w: number; h: number }
type Props = {
  doc: Scene
  l: Layer
  change: (l: Partial<Layer>, g?: string) => void
  commit: (next: Scene, group?: string) => void
  add: (l: Layer) => void
  activate: (id: string) => void
  tool: Tool
  switchTo: (key: Tool) => void
  brush: Stroke
  setBrush: (b: Stroke) => void
  box: Box
  crop: (b: Box) => void
  upload: () => void
  library: () => void
  images: Cache
  busy: boolean
  lockedRatio: boolean
  setRatio: (flag: boolean) => void
  split: boolean
  compareResult: () => void
  steps: string[]
  pointMode: string
  pointSelect: (m: '' | 'object' | 'remove') => void
  fillFrame: () => void
  editText: () => void
  fillBoard: () => void
  board: () => void
  insideFrame: boolean
  panInside: (enable: boolean) => void
  backEdit: boolean
  editBack: (enable: boolean) => void
  suggest: (kind: 'document' | 'old') => void
  suggestion?: Any
}
export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  unit = '',
  change,
  reset,
}: {
  label: string
  value: number
  min?: number
  max?: number
  unit?: string
  change: (v: number) => void
  reset?: number
}) {
  return (
    <label className="adjust">
      <span>
        {label}
        <output dir="ltr">
          {Math.round(value)}
          {unit}
        </output>
      </span>
      <input
        type="range"
        dir="ltr"
        aria-label={label}
        value={Math.round(value)}
        min={min}
        max={max}
        onDoubleClick={() => reset !== undefined && change(reset)}
        onChange={(e) => change(+e.target.value)}
      />
    </label>
  )
}
function Color({ label, value, set }: { label: string; value: string; set: (v: string) => void }) {
  return (
    <label className="ps-color">
      <input type="color" value={value} onChange={(e) => set(e.target.value)} />
      {label}
      <bdi>{value.toUpperCase()}</bdi>
    </label>
  )
}
export function LayerList({ doc, l, activate, change, commit, add }: Props) {
  const { t } = useLang()
  const i = doc.layers.indexOf(l)
  function rearrange(d: number) {
    const list = [...doc.layers]
    ;[list[i], list[i + d]] = [list[i + d], list[i]]
    commit({ ...doc, layers: list })
  }
  function remove() {
    const layers = doc.layers.filter((a) => a !== l)
    if (!layers.length) return
    commit({ ...doc, layers })
    activate(layers.at(-1)!.uid)
  }
  return (
    <section className="ps-layers">
      <h3>
        <Layers />
        {t('الطبقات', 'Layers')} <small>{doc.layers.length}</small>
        <span />
        <button
          disabled={i >= doc.layers.length - 1}
          onClick={() => rearrange(1)}
          title={t('تقديم', 'Forward')}
        >
          <ChevronUp />
        </button>
        <button disabled={!i} onClick={() => rearrange(-1)} title={t('تأخير', 'Backward')}>
          <ChevronDown />
        </button>
        <button
          onClick={() =>
            add({
              ...l,
              uid: crypto.randomUUID(),
              name: l.name + ' 2',
              x: l.x + doc.w * 0.04,
              y: l.y + doc.h * 0.04,
            })
          }
          title={t('تكرار', 'Duplicate')}
        >
          <Copy />
        </button>
        <button disabled={doc.layers.length <= 1} onClick={remove} title={t('حذف الطبقة', 'Remove layer')}>
          <Trash2 />
        </button>
      </h3>
      <div className="layerlist">
        {[...doc.layers].reverse().map((item) => {
          const Icon = item.kind === 'photo' ? Picture : item.kind === 'text' ? Type : Brush
          return (
            <div
              key={item.uid}
              className={'ps-layer ' + (l === item ? 'chosen' : '')}
              data-layer-id={item.uid}
              draggable={item.kind === 'photo'}
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-erth-layer', item.uid)
                e.dataTransfer.effectAllowed = 'move'
              }}
            >
              <button onClick={() => activate(item.uid)}>
                <Icon />
                <bdi>{item.kind === 'text' ? item.text : item.name}</bdi>
                <small>{item.opacity}%</small>
              </button>
              <button
                title={t('إظهار أو إخفاء', 'Show or hide')}
                onClick={() =>
                  commit({
                    ...doc,
                    layers: doc.layers.map((o) => (o === item ? { ...o, hidden: !o.hidden } : o)),
                  })
                }
              >
                {item.hidden ? <EyeOff /> : <Eye />}
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
export function Panel(props: Props) {
  const { tool, doc, l, change, commit, add, brush, setBrush, crop, box, upload, library, switchTo } = props
  const { t } = useLang()
  const fx = l.fx
  const isPhoto = l.kind === 'photo'
  const adjust = (values: Any, group = '') => change({ fx: { ...fx, ...values } }, group)
  const adjuster = (key: keyof typeof defaults, label: string, min: number, max: number, unit = '') => (
    <Slider
      key={key}
      label={label}
      min={min}
      max={max}
      unit={unit}
      value={fx[key] ?? Number(defaults[key])}
      change={(v) => adjust({ [key]: v }, key)}
      reset={Number(defaults[key])}
    />
  )
  function brushControls(modes: Stroke['mode'][]) {
    const choices = {
      brush: [t('فرشاة', 'Brush'), PenLine],
      erase: [t('ممحاة', 'Erase'), Eraser],
      restore: [t('استرجاع', 'Restore'), Undo2],
      rect: [t('مستطيل', 'Rectangle'), RectangleHorizontal],
      ellipse: [t('بيضاوي', 'Ellipse'), Circle],
      line: [t('خط', 'Line'), Minus],
    } as const
    return (
      <>
        <div className="ps-grid">
          {modes.map((m) => {
            const [label, Icon] = choices[m]
            return (
              <button
                key={m}
                aria-pressed={brush.mode === m}
                onClick={() => {
                  props.pointSelect('')
                  setBrush({ ...brush, mode: m })
                }}
              >
                <Icon />
                {label}
              </button>
            )
          })}
        </div>
        <Slider
          min={1}
          max={Math.max(50, Math.round(l.nw * 0.24))}
          value={brush.size}
          unit=" px"
          label={t('حجم الفرشاة', 'Brush size')}
          change={(size) => setBrush({ ...brush, size })}
        />
        <Slider
          label={t('عتامة الفرشاة', 'Brush opacity')}
          min={1}
          value={brush.opacity}
          unit="%"
          change={(opacity) => setBrush({ ...brush, opacity })}
        />
        <p>
          {t(
            'اسحب فوق اللوحة للرسم على الطبقة المحددة.',
            'Drag across the canvas to mark the selected layer.',
          )}
        </p>
      </>
    )
  }
  function transforms() {
    return (
      <>
        <Slider
          label={t('زاوية الدوران', 'Rotation')}
          unit="°"
          min={-360}
          max={360}
          value={l.rotation}
          change={(rotation) => change({ rotation }, 'rotation')}
          reset={0}
        />
        <div className="ps-grid">
          <button onClick={() => change({ flipX: !l.flipX })} aria-pressed={l.flipX}>
            <FlipHorizontal2 />
            {t('قلب أفقي', 'Flip X')}
          </button>
          <button onClick={() => change({ flipY: !l.flipY })} aria-pressed={l.flipY}>
            <FlipVertical2 />
            {t('قلب رأسي', 'Flip Y')}
          </button>
        </div>
      </>
    )
  }
  const sizeFactor = Math.min(doc.w / l.nw, doc.h / l.nh)
  const fit = Math.min(doc.w / l.w, doc.h / l.h)
  function scaleLayer(scale: number) {
    change({ w: (l.w * scale * fit) / 100, h: (l.h * scale * fit) / 100 }, 'layer-scale')
  }
  function scaleControl() {
    return (
      <Slider
        label={t('حجم الطبقة', 'Layer size')}
        min={2}
        max={350}
        unit="%"
        value={100 / fit}
        change={scaleLayer}
        reset={100}
      />
    )
  }
  if (['pixel', 'filter', 'cut', 'restore'].includes(tool) && !isPhoto)
    return (
      <p>
        {t(
          'حدّد طبقة صورة من قائمة الطبقات لاستخدام هذه الأداة.',
          'Select a photo layer from the layer list to use this tool.',
        )}
      </p>
    )
  function aspect() {
    return (
      <button
        className="ps-lock"
        data-testid="lock-aspect"
        aria-pressed={props.lockedRatio}
        onClick={() => props.setRatio(!props.lockedRatio)}
      >
        {props.lockedRatio ? <Lock /> : <LockOpen />}
        {props.lockedRatio
          ? t('الزوايا تحافظ على النسبة', 'Corners preserve proportions')
          : t('تغيير حجم حرّ', 'Free corner resizing')}
      </button>
    )
  }
  switch (tool) {
    case 'frames':
      return <FramePanel {...props} />
    case 'ocr':
      return null
    case 'restore':
      return (
        <>
          <div className="recipe-shortcuts">
            <button
              className="btn"
              disabled={props.busy}
              data-testid="auto-old"
              onClick={() => props.suggest('old')}
            >
              <WandSparkles />
              {t('ترميم الصور القديمة', 'Restore old photo')}
            </button>
            <button
              className="btn"
              disabled={props.busy}
              data-testid="auto-document"
              onClick={() => props.suggest('document')}
            >
              <ScanLine />
              {t('تحسين الوثائق', 'Enhance document')}
            </button>
          </div>
          {props.suggestion && (
            <div className="recipe-info">
              <strong>{t('قياسات الصورة', 'Image analysis')}</strong>
              <p>
                {t('سطوع', 'Brightness')} {props.suggestion.brightness} · {t('مدى التباين', 'Tonal span')}{' '}
                {props.suggestion.contrast} · {t('تشويش تقديري', 'Noise estimate')} {props.suggestion.noise}
              </p>
              {adjuster('contrast', t('التباين', 'Contrast'), 10, 250, '%')}
              {adjuster('noise', t('خفض الضجيج', 'Noise reduction'), 0, 20)}
              {adjuster('sharp', t('تحديد التفاصيل', 'Sharpen'), 0, 250, '%')}
              {adjuster('tone', t('التباين الموضعي', 'Local contrast'), 0, 100, '%')}
              {adjuster('clarity', t('الوضوح', 'Clarity'), 0, 100, '%')}
            </div>
          )}
          <button
            className="btn small add-preset"
            data-testid="compare-restoration"
            aria-pressed={props.split}
            onClick={props.compareResult}
          >
            <SplitSquareHorizontal />
            {props.split
              ? t('عرض النتيجة كاملة', 'Show result')
              : t('مقارنة قبل وبعد', 'Compare before & after')}
          </button>
          {props.steps.length > 0 && (
            <div className="prior-steps">
              <h4>{t('الترميمات المطبّقة في المختبر', 'Lab steps already applied')}</h4>
              {props.steps.map((s, i) => (
                <span key={i}>
                  {i + 1} · {s}
                </span>
              ))}
            </div>
          )}
          <Presets recover doc={doc} l={l} adjust={adjust} images={props.images} busy={props.busy} />
          {fx.recovery && fx.recovery !== 'none' && (
            <>
              <Slider
                label={t('قوّة الترميم', 'Restoration strength')}
                value={fx.strength ?? 82}
                unit="%"
                change={(strength) => adjust({ strength }, 'strength')}
                reset={82}
              />
              <p>
                {t(
                  'يمكنك متابعة التعديل أو حفظ النتيجة من تصدير.',
                  'Continue editing, or use Export to save your result.',
                )}
              </p>
            </>
          )}
          <button className="btn small" onClick={() => switchTo('filter')}>
            <Palette />
            {t('إضافة فلتر', 'Add a filter')}
          </button>
        </>
      )
    case 'move':
      return (
        <>
          <p>
            {t(
              'اسحب الزوايا لتغيير الحجم والجوانب لتمديد الصورة. استخدم المقبض الدائري لتدويرها.',
              'Drag a corner to scale, a side to stretch or the circular handle to rotate.',
            )}
          </p>
          <div className="ps-grid">
            {isPhoto && (
              <button data-testid="move-fill" onClick={props.fillBoard}>
                <Maximize />
                {t('ملء اللوحة', 'Fill canvas')}
              </button>
            )}
            <button data-testid="move-board" onClick={props.board}>
              <PanelTop />
              {t('مساحة العمل', 'Canvas size')}
            </button>
          </div>
          {aspect()}
          {scaleControl()}
          <div className="ps-grid">
            <button onClick={() => change({ x: doc.w / 2, y: doc.h / 2 })}>
              <Move />
              {t('توسيط', 'Center')}
            </button>
            <button
              onClick={() =>
                change({
                  w: l.kind === 'text' ? l.w * fit : l.nw * sizeFactor,
                  h: l.kind === 'text' ? l.h * fit : l.nh * sizeFactor,
                  x: doc.w / 2,
                  y: doc.h / 2,
                  rotation: 0,
                })
              }
            >
              <Maximize />
              {t('ملاءمة', 'Fit')}
            </button>
          </div>
          {transforms()}
          <Slider
            label={t('تمديد أفقي', 'Stretch width')}
            unit=" px"
            min={1}
            max={doc.w * 3}
            value={l.w}
            change={(w) => change({ w }, 'width')}
          />
          <Slider
            label={t('تمديد رأسي', 'Stretch height')}
            unit=" px"
            min={1}
            max={doc.h * 3}
            value={l.h}
            change={(h) => change({ h }, 'height')}
          />
        </>
      )
    case 'back':
      return (
        <>
          <UserBackgrounds doc={doc} l={l} commit={commit} />
          {!['none', 'color'].includes(doc.back) && <BackgroundPanel {...props} />}
          {isPhoto && (
            <button
              className="btn small"
              data-testid="set-as-background"
              onClick={() =>
                commit({
                  ...doc,
                  back: 'asset:' + l.asset,
                  backFit: 'cover',
                  frame: undefined,
                  layers: doc.layers.map((o) => (o === l ? { ...o, hidden: true } : o)),
                })
              }
              disabled={!!l.sourceVersion}
            >
              {t('استخدام أصل الطبقة كخلفية', 'Use original photo as backdrop')}
            </button>
          )}
          <p>
            {t(
              'اختر مشهدًا لعزل المنتج تلقائيًا ووضعه على المنصّة.',
              'Pick a scene to cut out and position your product.',
            )}
          </p>
          <div className="ps-grid ps-backs">
            {studioBackdrops.map((key, i) => {
              const name = [
                t('الحجر الرملي', 'Sandstone'),
                t('مخمل زمردي', 'Emerald'),
                t('ضوء اللؤلؤ', 'Pearl light'),
                t('صنعاء القديمة', 'Old Sana’a'),
              ][i]
              return (
                <button
                  key={key}
                  data-testid={'back-' + key}
                  aria-pressed={doc.back === key}
                  onClick={() =>
                    commit(isPhoto ? stageProduct(doc, l, key) : { ...doc, back: key, frame: undefined })
                  }
                >
                  <img src={'/media/' + key + '.webp'} alt="" />
                  {doc.back === key && (
                    <i>
                      <Check />
                    </i>
                  )}
                  <span>{name}</span>
                </button>
              )
            })}
          </div>
          <div className="ps-grid">
            <button aria-pressed={doc.back === 'none'} onClick={() => commit({ ...doc, back: 'none' })}>
              <span className="checker" />
              {t('شفافة', 'Transparent')}
            </button>
            <button aria-pressed={doc.back === 'color'} onClick={() => commit({ ...doc, back: 'color' })}>
              <i style={{ background: doc.color }} />
              {t('لون ثابت', 'Solid color')}
            </button>
          </div>
          {doc.back === 'color' && (
            <Color
              label={t('لون الخلفية', 'Backdrop')}
              value={doc.color}
              set={(color) => commit({ ...doc, color }, 'back-color')}
            />
          )}
          {scaleControl()}
          <Slider
            label={t('ظلّ المنتج', 'Drop shadow')}
            unit="%"
            value={l.shadow}
            change={(shadow) => change({ shadow }, 'shadow')}
          />
        </>
      )
    case 'merge':
      return (
        <>
          <button className="btn primary" onClick={upload}>
            <ImagePlus />
            {t('إضافة صورة أو أكثر', 'Add photos')}
          </button>
          <button className="btn small" onClick={library}>
            {t('اختيار صور من الأرشيف', 'Choose from archive')}
          </button>
          <ArrangePhotos doc={doc} commit={commit} />
          <p>
            {t(
              'ألصق الصور بـ Ctrl + V أو اسحبها إلى إطار فارغ. يمكنك سحب صورة من قائمة الطبقات إلى أي إطار لتبديل المحتوى.',
              'Paste with Ctrl + V or drop onto an empty frame. Drag a photo from Layers onto a frame to replace or swap it.',
            )}
          </p>
          <label>
            {t('وضع الدمج', 'Blend mode')}
            <select
              value={l.blend}
              data-testid="blend"
              onChange={(e) => change({ blend: e.target.value as GlobalCompositeOperation })}
            >
              {[
                ['source-over', t('عادي', 'Normal')],
                ['multiply', t('ضرب', 'Multiply')],
                ['screen', t('إضاءة', 'Screen')],
                ['overlay', t('تراكب', 'Overlay')],
                ['soft-light', t('ضوء ناعم', 'Soft light')],
                ['darken', t('تعتيم', 'Darken')],
                ['lighten', t('تفتيح', 'Lighten')],
                ['difference', t('الفرق', 'Difference')],
                ['color', t('اللون', 'Color')],
              ].map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Slider
            label={t('عتامة الطبقة', 'Layer opacity')}
            unit="%"
            value={l.opacity}
            change={(opacity) => change({ opacity }, 'opacity')}
          />
          {aspect()}
          {scaleControl()}
          {transforms()}
        </>
      )
    case 'draw':
      return (
        <>
          <button
            className="btn small"
            onClick={() => add(layer('ink', doc.w, doc.h, t('رسم حرّ', 'Freehand')))}
          >
            <Plus />
            {t('طبقة رسم جديدة', 'New drawing layer')}
          </button>
          {l.kind !== 'text' && (
            <>
              {brushControls(
                isPhoto
                  ? ['brush', 'line', 'rect', 'ellipse', 'erase', 'restore']
                  : ['brush', 'line', 'rect', 'ellipse', 'erase'],
              )}
              <Color
                label={t('لون الرسم', 'Stroke color')}
                value={brush.color}
                set={(color) => setBrush({ ...brush, color })}
              />
              <div className="swatches">
                {['#ffffff', '#e7c17c', '#00ba8c', '#395bed', '#f34636', '#121212'].map((color) => (
                  <button
                    title={color}
                    key={color}
                    style={{ background: color }}
                    onClick={() => setBrush({ ...brush, color })}
                  />
                ))}
              </div>
              <button className="btn small" disabled={!l.marks.length} onClick={() => change({ marks: [] })}>
                {t('مسح علامات الطبقة', 'Clear layer marks')}
              </button>
            </>
          )}
        </>
      )
    case 'cut':
      return (
        <>
          <button
            className="btn primary"
            data-testid="cut-pro"
            disabled={!isPhoto || props.busy}
            onClick={() => {
              props.pointSelect('')
              commit({
                ...doc,
                back: doc.layers.length === 1 ? 'none' : doc.back,
                layers: doc.layers.map((o) =>
                  o === l
                    ? {
                        ...l,
                        hidden: false,
                        shadow: 0,
                        fx: { ...fx, cut: 'pro', feather: 0, spill: 0, pick: null, seed: null, cleanup: 75 },
                      }
                    : o,
                ),
              })
            }}
          >
            <WandSparkles />
            {t('عزل دقيق بالذكاء الاصطناعي', 'Precision AI cutout')}
          </button>
          <button
            className="btn"
            data-testid="cut-auto"
            onClick={() => {
              props.pointSelect('')
              commit({
                ...doc,
                back: doc.layers.length === 1 ? 'none' : doc.back,
                layers: doc.layers.map((o) =>
                  o === l ? { ...l, fx: { ...fx, cut: 'auto', pick: null }, hidden: false, shadow: 0 } : o,
                ),
              })
            }}
          >
            <Scissors />
            {t('إزالة الخلفية تلقائيًا', 'Remove background')}
          </button>
          <div className="ps-grid">
            <button
              data-testid="pick-object"
              aria-pressed={props.pointMode === 'object'}
              onClick={() => props.pointSelect(props.pointMode === 'object' ? '' : 'object')}
            >
              {t('عزل جسم بالنقر', 'Lift object')}
            </button>
            <button
              data-testid="remove-object"
              aria-pressed={props.pointMode === 'remove'}
              onClick={() => props.pointSelect(props.pointMode === 'remove' ? '' : 'remove')}
            >
              {t('مسح جسم وملء مكانه', 'Erase and fill')}
            </button>
          </div>
          <p>
            {props.pointMode === 'remove'
              ? t(
                  'انقر داخل الجسم لمسحه وتقدير ما خلفه من البكسلات المحيطة.',
                  'Click inside the object. Fill is inferred from neighbouring pixels.',
                )
              : t(
                  'اختر العزل ثم اضغط داخل الجسم. يُضاف بطبقة مستقلة وتُخفى الصورة الأصلية. أظهرها من رمز العين.',
                  'Lift an object by clicking inside it. It gets its own layer. Use the eye to show the original.',
                )}
          </p>
          <label>
            {t('طريقة العزل', 'Segmentation')}
            <select
              value={fx.cut}
              onChange={(e) => {
                props.pointSelect('')
                adjust({ cut: e.target.value, pick: null, seed: null })
              }}
            >
              {fx.cut === 'object' && <option value="object">{t('جسم محدد', 'Selected object')}</option>}
              {fx.cut === 'remove' && (
                <option value="remove">{t('تعبئة مكان الجسم', 'Object removed')}</option>
              )}
              <option value="off">{t('الأصل', 'Original')}</option>
              <option value="auto">{t('تلقائي', 'Automatic')}</option>
              <option value="solid">{t('خلفية موحّدة', 'Uniform color')}</option>
              <option value="pro">{t('عزل دقيق · حواف محسّنة', 'Precision · Refined edges')}</option>
              <option value="ai">{t('عزل ذكي محلي', 'Local AI cutout')}</option>
              <option value="grab">{t('مشهد معقّد', 'Complex scene')}</option>
            </select>
          </label>
          {fx.cut !== 'off' && (
            <>
              {fx.cut === 'pro' && (
                <>
                  <p>
                    {t(
                      'خفّف هالة اللون حول الجسم، واستخدم الفرشاة لاستعادة التفاصيل الدقيقة.',
                      'Reduce the fringe around the object and use the brush to restore fine details.',
                    )}
                  </p>
                  {adjuster('cleanup', t('إزالة هالة الخلفية', 'Edge decontamination'), 0, 100, '%')}
                </>
              )}
              {!['ai', 'grab', 'pro'].includes(fx.cut) &&
                adjuster('tolerance', t('حساسية اللون', 'Color tolerance'), 2, 175)}
              {adjuster('feather', t('تنعيم الحواف', 'Feather'), 0, 15, ' px')}
              {adjuster('spill', t('توسيع القناع', 'Expand mask'), -10, 10, ' px')}
            </>
          )}
          {fx.cut === 'solid' && (
            <Color
              label={t('لون العزل', 'Key color')}
              value={
                '#' +
                (fx.pick || [255, 255, 255]).map((v: number) => v.toString(16).padStart(2, '0')).join('')
              }
              set={(hex) =>
                adjust(
                  {
                    pick: hex
                      .slice(1)
                      .match(/../g)!
                      .map((x) => parseInt(x, 16)),
                  },
                  'key-color',
                )
              }
            />
          )}
          {fx.cut === 'object' && doc.layers.some((o) => o !== l && o.asset === l.asset) && (
            <button
              className="btn small"
              data-testid="toggle-source"
              onClick={() => {
                const source = doc.layers.slice(0, doc.layers.indexOf(l)).findLast((o) => o.asset === l.asset)
                if (source)
                  commit({
                    ...doc,
                    layers: doc.layers.map((o) => (o === source ? { ...o, hidden: !o.hidden } : o)),
                  })
              }}
            >
              <Eye />
              {t('إظهار أو إخفاء الصورة الأصلية', 'Toggle original image')}
            </button>
          )}
          <h4>{t('تصحيح يدوي', 'Manual refinement')}</h4>
          {brushControls(['erase', 'restore'])}
          <button
            className="btn small"
            onClick={() =>
              change({
                fx: { ...fx, cut: 'off', pick: null },
                marks: l.marks.filter((m) => !['erase', 'restore'].includes(m.mode)),
              })
            }
          >
            {t('إلغاء العزل والتصحيحات', 'Reset mask and corrections')}
          </button>
        </>
      )
    case 'crop':
      return <Geometry key={doc.w + 'x' + doc.h} {...props} />
    case 'text':
      return (
        <>
          <button
            className="btn primary"
            onClick={() =>
              add({
                ...layer('text', 1, 1, t('نص', 'Text')),
                x: doc.w / 2,
                font: 'cairo',
                weight: 700,
                text: t('أضف لمستك', 'Your message'),
                h: doc.h * 0.07,
                w: doc.w * 0.88,
                y: doc.h * 0.14,
                shadow: 45,
              })
            }
          >
            <Type />
            {t('إضافة نص', 'Add text')}
          </button>
          {l.kind === 'text' && (
            <>
              <button className="btn small" data-testid="text-edit" onClick={props.editText}>
                <PenLine />
                {t('تحرير على اللوحة', 'Edit on canvas')}
              </button>
              <label>
                {t('المحتوى', 'Content')}
                {l.text.includes('\n') ? (
                  <textarea
                    dir="auto"
                    rows={3}
                    maxLength={1200}
                    value={l.text}
                    onChange={(e) => change(textChange(l, e.target.value), 'text')}
                  />
                ) : (
                  <input
                    type="text"
                    dir="auto"
                    maxLength={1200}
                    value={l.text}
                    onChange={(e) => change(textChange(l, e.target.value), 'text')}
                  />
                )}
              </label>
              <FontPicker l={l} t={t} change={change} />
              <Color
                label={t('لون النص', 'Color')}
                value={l.color}
                set={(color) => change({ color }, 'font-color')}
              />
              <Slider
                label={t('حجم الخط', 'Font size')}
                min={1}
                max={Math.round(doc.h * 0.45) || 1}
                value={fontPixels(l)}
                unit=" px"
                change={(size) => change(textChange(l, l.text, l.spacing, size), 'font-size')}
              />
              <Slider
                label={t('تباعد الأسطر', 'Line spacing')}
                min={80}
                max={250}
                value={(l.spacing ?? 1.25) * 100}
                unit="%"
                change={(value) => change(textChange(l, l.text, value / 100), 'line-spacing')}
              />
              <label>
                <input
                  type="checkbox"
                  checked={l.weight > 400}
                  onChange={(e) => change({ weight: e.target.checked ? 700 : 400 })}
                />
                {t('خط عريض', 'Bold')}
              </label>
              <Slider
                label={t('ظلّ النص', 'Shadow')}
                value={l.shadow}
                change={(shadow) => change({ shadow }, 'shadow')}
              />
              {transforms()}
              <p>
                {t(
                  'انقر النص مرتين لتعديله مباشرة. اسحبه لتغيير موضعه.',
                  'Double-click to edit in place. Drag to move.',
                )}
              </p>
            </>
          )}
        </>
      )
    case 'pixel':
      return (
        <>
          <p>
            {t(
              'تظهر التعديلات أثناء السحب. مرّر المؤشر فوق الصورة لقراءة اللون.',
              'Adjustments preview while you drag. Hover to inspect the colour.',
            )}
          </p>
          {adjuster('light', t('السطوع', 'Brightness'), -100, 100)}
          {adjuster('contrast', t('التباين', 'Contrast'), 10, 250, '%')}
          {adjuster('saturation', t('التشبّع', 'Saturation'), 0, 240, '%')}
          {adjuster('gamma', t('جاما', 'Gamma'), 20, 300, '%')}
          <h4>{t('قنوات الألوان', 'Color channels')} · RGB</h4>
          {adjuster('red', t('الأحمر', 'Red'), -100, 100)}
          {adjuster('green', t('الأخضر', 'Green'), -100, 100)}
          {adjuster('blue', t('الأزرق', 'Blue'), -100, 100)}
          <button
            className="btn small"
            onClick={() =>
              adjust({ light: 0, contrast: 100, saturation: 100, gamma: 100, red: 0, green: 0, blue: 0 })
            }
          >
            {t('استعادة قيم البكسل', 'Reset pixels')}
          </button>
        </>
      )
    case 'filter':
      return (
        <>
          <Presets doc={doc} l={l} adjust={adjust} images={props.images} busy={props.busy} />
          {fx.filter === 'binary' && adjuster('threshold', t('العتبة', 'Threshold'), 1, 254)}
          {adjuster('noise', t('تقليل الضجيج المتكرّر', 'Non-local denoise'), 0, 20)}
          {adjuster('tone', t('التباين الموضعي', 'Local contrast'), 0, 100, '%')}
          {adjuster('clarity', t('الوضوح', 'Clarity'), 0, 100, '%')}
          {adjuster('smooth', t('تنعيم مع حفظ الحواف', 'Edge-preserving smooth'), 0, 25)}
          {adjuster('sharp', t('تحديد التفاصيل', 'Sharpen'), 0, 250, '%')}
          {adjuster('blur', t('تمويه غاوسي', 'Gaussian blur'), 0, 15)}
          {adjuster('median', t('وسيط لإزالة التشويش', 'Median filter'), 0, 5)}
          <button
            className="btn small"
            onClick={() =>
              adjust({
                filter: 'none',
                threshold: 127,
                noise: 0,
                tone: 0,
                clarity: 0,
                smooth: 0,
                sharp: 0,
                blur: 0,
                median: 0,
              })
            }
          >
            {t('إلغاء الفلاتر', 'Reset filters')}
          </button>
        </>
      )
  }
}
function ArrangePhotos({ doc, commit }: Pick<Props, 'doc' | 'commit'>) {
  const { t } = useLang()
  const [arrangement, set] = useState<Layout>('grid')
  const [gap, space] = useState(1)
  if (doc.layers.filter((o) => !o.hidden && (o.kind === 'photo' || emptyFrame(o))).length < 2) return null
  return (
    <section className="desk-arrange">
      <h4>{t('توزيع الصور الظاهرة', 'Arrange visible photos')}</h4>
      <LayoutButtons
        active={arrangement}
        onLayout={(layout) => {
          set(layout)
          commit(layoutPhotos(doc, layout, gap))
        }}
      />
      <Slider
        label={t('المسافة بين الصور', 'Gutter')}
        max={8}
        value={gap}
        unit="%"
        change={(n) => {
          space(n)
          commit(layoutPhotos(doc, arrangement, n), 'gutter')
        }}
      />
    </section>
  )
}
function FitOptions({ value, change }: { value?: Fit; change: (key: Fit) => void }) {
  const { t } = useLang()
  return (
    <div className="fit-options">
      {(
        [
          ['cover', t('ملء', 'Fill')],
          ['contain', t('احتواء', 'Fit')],
          ['stretch', t('تمديد', 'Stretch')],
        ] as const
      ).map(([key, name]) => (
        <button
          key={key}
          data-testid={'fit-' + key}
          aria-pressed={(value || 'cover') === key}
          onClick={() => change(key)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
function BackgroundPanel({ doc, commit, editBack, backEdit }: Props) {
  const { t } = useLang(),
    f = frame(doc)
  function adjust(p: Partial<typeof f>) {
    commit({ ...doc, frame: { ...f, ...p } }, 'backdrop')
  }
  return (
    <div className="recipe-info">
      <button
        data-testid="edit-back"
        aria-pressed={backEdit}
        className="btn small"
        onClick={() => editBack(!backEdit)}
      >
        <Move />
        {backEdit
          ? t('إنهاء تحريك الخلفية', 'Finish moving background')
          : t('تحريك الخلفية وتغيير حجمها', 'Move and resize background')}
      </button>
      <FitOptions value={doc.backFit} change={(backFit) => commit({ ...doc, backFit })} />
      <Slider
        label={t('حجم الخلفية', 'Backdrop scale')}
        unit="%"
        min={10}
        max={400}
        value={(f.w / doc.w) * 100}
        change={(v) => adjust({ w: (doc.w * v) / 100, h: (f.h * doc.w * v) / (100 * f.w) })}
      />
      <Slider
        label={t('الموضع الأفقي', 'Horizontal position')}
        unit="%"
        min={-100}
        max={200}
        value={(100 * f.x) / doc.w}
        change={(v) => adjust({ x: (v * doc.w) / 100 })}
      />
      <Slider
        label={t('الموضع الرأسي', 'Vertical position')}
        unit="%"
        min={-100}
        max={200}
        value={(100 * f.y) / doc.h}
        change={(v) => adjust({ y: (v * doc.h) / 100 })}
      />
      <button className="textlink" onClick={() => commit({ ...doc, frame: undefined, backFit: 'cover' })}>
        {t('إعادة توسيط وملء اللوحة', 'Reset to fill canvas')}
      </button>
    </div>
  )
}
function FramePanel({
  doc,
  l,
  change,
  add,
  fillFrame,
  panInside,
  insideFrame,
  commit,
  activate,
  board,
}: Props) {
  const { t } = useLang()
  const choices = [
    ['rect', t('كامل اللوحة', 'Full canvas'), PanelTop],
    ['square', t('مربّع', 'Square'), Square],
    ['circle', t('دائرة', 'Circle'), Circle],
    ['rounded', t('مستدير', 'Rounded'), RectangleHorizontal],
    ['diamond', t('معيّن', 'Diamond'), Diamond],
    ['arch', t('قوس', 'Arch'), RectangleVertical],
    ['heart', t('قلب', 'Heart'), Heart],
    ['star', t('نجمة', 'Star'), Star],
    ['phone', t('آيفون 17', 'iPhone 17'), Smartphone],
  ] as const
  function create(mask: Mask, empty = false) {
    panInside(false)
    if (empty || l.kind === 'text' || (l.kind === 'ink' && !framed(l))) {
      const entry = layer('ink', 64, 64, t('إطار فارغ', 'Empty frame'))
      add({ ...entry, ...applyFrame(entry, mask, doc) })
    } else change({ ...applyFrame(l, mask, doc), hidden: false })
  }
  return (
    <>
      <p>
        {t(
          'اختر شكلًا للصورة المحددة أو أضف إطارًا فارغًا. اسحب صورة من جهازك إلى وسطه لملئه.',
          'Shape your selected photo or add an empty frame. Drop a file in its centre to fill it.',
        )}
      </p>
      <div className="ps-grid frame-options">
        {choices.map(([key, title, Icon]) => (
          <button
            data-testid={'frame-' + key}
            key={key}
            aria-pressed={l.mask === key}
            onClick={() => create(key)}
          >
            <Icon />
            {title}
          </button>
        ))}
      </div>
      <button
        className="btn small"
        data-testid="empty-frame"
        onClick={() => create(l.mask && framed(l) ? l.mask : 'square', true)}
      >
        <Plus />
        {t('إطار فارغ جديد', 'New empty frame')}
      </button>
      <section className="desk-arrange">
        <h4>{t('أضف إطارات لعدة صور', 'Add a frame grid')}</h4>
        <div className="ps-grid desk-frame-grid">
          {([2, 3, 4, 6] as const).map((n) => (
            <button
              key={n}
              data-testid={'frames-' + n}
              disabled={n + doc.layers.length > 30}
              onClick={() => {
                const next = addGrid(doc, n, n === 3 ? 'feature' : 'grid', t('إطار', 'Frame'))
                commit(next)
                activate(next.layers[doc.layers.length].uid)
              }}
            >
              <i style={{ gridTemplateColumns: 'repeat(' + (n === 6 ? 3 : 2) + ',1fr)' }}>
                {Array.from({ length: n }, (_, j) => (
                  <i key={j} style={n === 3 && j === 0 ? { gridRow: 'span 2' } : {}} />
                ))}
              </i>
              {n}
            </button>
          ))}
        </div>
        <button className="textlink" onClick={board}>
          <Maximize />
          {t('تغيير مقاس اللوحة', 'Resize canvas')}
        </button>
      </section>
      {framed(l) && (
        <>
          <button className="btn primary" data-testid="fill-frame" onClick={fillFrame}>
            <ImagePlus />
            {l.kind === 'ink'
              ? t('تعبئة الإطارات بالصور', 'Fill frames')
              : t('تبديل الصورة', 'Replace photo')}
          </button>
          {l.kind === 'photo' && (
            <>
              <FitOptions value={l.fit} change={(fit) => change({ fit, panX: 0, panY: 0, zoom: 100 })} />
              <p>
                {t(
                  'انقر مرتين على الإطار لتحريك الصورة داخله. استخدم عجلة الفأرة للتكبير.',
                  'Double-click the frame to reposition the photo. Use the wheel to zoom.',
                )}
              </p>
              <button
                className="btn small"
                data-testid="pan-inside"
                aria-pressed={insideFrame}
                onClick={() => panInside(!insideFrame)}
              >
                <Move />
                {insideFrame
                  ? t('إنهاء ضبط الصورة', 'Finish adjusting photo')
                  : t('تحريك الصورة داخل الإطار', 'Move photo inside frame')}
              </button>
              <Slider
                label={t('تكبير داخل الإطار', 'Inner zoom')}
                unit="%"
                min={100}
                max={500}
                value={l.zoom ?? 100}
                change={(zoom) => change({ zoom }, 'zoom')}
              />
              <Slider
                label={t('أفقي', 'Horizontal')}
                min={-100}
                value={l.panX ?? 0}
                change={(panX) => change({ panX }, 'panX')}
              />
              <Slider
                label={t('رأسي', 'Vertical')}
                min={-100}
                value={l.panY ?? 0}
                change={(panY) => change({ panY }, 'panY')}
              />
            </>
          )}
          <Color
            label={t('لون الإطار', 'Frame color')}
            value={l.rim ?? '#dbb778'}
            set={(rim) => change({ rim }, 'rim')}
          />
          <Slider
            label={t('سماكة الإطار', 'Border width')}
            unit="%"
            max={18}
            value={l.border ?? 2}
            change={(border) => change({ border }, 'border')}
          />
          <button
            className="btn small"
            onClick={() => {
              panInside(false)
              change({ mask: 'none', h: (l.w * l.nh) / l.nw })
            }}
          >
            {t('إلغاء الإطار', 'Clear frame')}
          </button>
        </>
      )}
    </>
  )
}
function Geometry({ doc, box, crop, commit, switchTo }: Props) {
  const { t } = useLang()
  const [w, W] = useState(doc.w),
    [h, H] = useState(doc.h),
    [lock, link] = useState(true)
  function scale() {
    try {
      validateSize(w, h)
      commit(resized(doc, w, h))
      switchTo('move')
    } catch (e) {
      showError(e)
    }
  }
  function center(r: number) {
    const w = Math.max(1, Math.round(Math.min(doc.w, doc.h * r))),
      h = Math.max(1, Math.round(Math.min(doc.h, doc.w / r)))
    crop({ x: Math.round((doc.w - w) / 2), y: Math.round((doc.h - h) / 2), w, h })
  }
  return (
    <>
      <h4>{t('تغيير الأبعاد بالبكسل', 'Resize in pixels')}</h4>
      <div className="size-row" dir="ltr">
        <label>
          {t('العرض', 'Width')}
          <input
            type="number"
            data-testid="width"
            min="1"
            max="8192"
            value={w || ''}
            onChange={(e) => {
              W(+e.target.value)
              if (lock) H(Math.round((+e.target.value * doc.h) / doc.w))
            }}
          />
        </label>
        <button title={t('تثبيت النسبة', 'Lock aspect ratio')} onClick={() => link(!lock)}>
          {lock ? <Lock /> : <LockOpen />}
        </button>
        <label>
          {t('الارتفاع', 'Height')}
          <input
            type="number"
            min="1"
            max="8192"
            value={h || ''}
            onChange={(e) => {
              H(+e.target.value)
              if (lock) W(Math.round((+e.target.value * doc.w) / doc.h))
            }}
          />
        </label>
      </div>
      <button className="btn small" data-testid="resize" onClick={scale}>
        <Maximize />
        {t('تطبيق الحجم', 'Apply resize')}
      </button>
      <h4>{t('قصّ اللوحة', 'Crop canvas')}</h4>
      <p>
        {t(
          'ارسم مستطيلًا فوق الصورة أو اختر نسبة جاهزة.',
          'Drag a rectangle over the image or select a ratio.',
        )}
      </p>
      <div className="ps-grid" dir="ltr">
        {[
          [1, 1],
          [4, 5],
          [16, 9],
          [9, 16],
        ].map(([x, y]) => (
          <button key={x} onClick={() => center(x / y)}>
            {x} ∶ {y}
          </button>
        ))}
      </div>
      <button
        className="btn primary"
        data-testid="crop"
        onClick={() => {
          commit(cropped(doc, box.x, box.y, box.w, box.h))
          switchTo('move')
        }}
      >
        <Crop />
        {t('قصّ', 'Crop')}{' '}
        <bdi>
          {box.w} × {box.h}
        </bdi>
      </button>
      <h4>{t('تدوير اللوحة', 'Rotate canvas')}</h4>
      <div className="ps-grid">
        <button onClick={() => commit(rotated(doc, -1))}>
          <RotateCcw />
          90°
        </button>
        <button data-testid="rotate" onClick={() => commit(rotated(doc, 1))}>
          <RotateCw />
          90°
        </button>
      </div>
    </>
  )
}
