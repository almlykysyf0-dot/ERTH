import { useRef, useState } from 'react'
import { Clock3, Flame, Heart, ImagePlus, LoaderCircle, Sparkles, Trash2, Wind, Zap } from 'lucide-react'
import { showError, useLang } from '../common'
import { imageCanvas, clamp, type Scene, type Fx } from './project'
import { label } from './rig'

const entries = [
  ['fire', 'لهب', 'Flame', '#ff671c', Flame],
  ['sparkle', 'بريق', 'Sparkles', '#fddc82', Sparkles],
  ['smoke', 'دخان', 'Smoke', '#aab8c6', Wind],
  ['lightning', 'برق', 'Lightning', '#7bcaff', Zap],
  ['heart', 'قلوب', 'Hearts', '#ff4677', Heart],
  ['image', 'صورة', 'Image', '#ffffff', ImagePlus],
] as const
type Settings = {
  scene: Scene
  index: number
  joint: number
  time: number
  update: (newScene: Scene) => void
}

export default function EffectsPanel({ scene, index, joint, time, update }: Settings) {
  const { t, en } = useLang()
  const file = useRef<HTMLInputElement>(null)
  const [loading, busy] = useState(false)
  const [target, chooseTarget] = useState(-1)
  const [selected, select] = useState(-1)
  const latest = useRef(scene)
  latest.current = scene
  const attached = scene.effects.flatMap((e, i) => (e.actor === index ? [i] : []))
  const active = attached.includes(selected) ? selected : (attached.at(-1) ?? -1)
  const effect = scene.effects[active]
  const anchor = target < 0 ? joint : target
  const person = scene.actors[index]
  if (!person) return null
  const atLimit = scene.effects.length >= 48
  const shoulder = person.rest[11],
    other = person.rest[12]
  const span = clamp(Math.hypot(shoulder.x - other.x, shoulder.y - other.y), 54, 940)
  const radius = Math.round(span * 0.24)
  const window = Math.round(span * 1.8)
  const title = (kind: string) => {
    const entry = entries.find((row) => row[0] === kind) ?? entries[5]
    return t(entry[1], entry[2])
  }
  function attach(kind: string, attachment?: string) {
    const current = latest.current
    if (!current.actors[index]?.rest[anchor] || current.effects.length >= 48) return
    const color = entries.find((row) => row[0] === kind)?.[3] ?? '#ffffff'
    const start = time >= current.duration - 0.01 ? 0 : clamp(time, 0, current.duration)
    const fx = {
      actor: index,
      kind,
      attachment,
      color,
      joint: anchor,
      size: attachment ? 2 * radius : radius,
      start,
      end: current.duration,
      angle: 0,
      opacity: 1,
      dx: 0,
      dy: 0,
    }
    select(current.effects.length)
    update({ ...current, effects: [...current.effects, fx] })
  }
  function edit(part: Partial<Fx>) {
    update({ ...scene, effects: scene.effects.map((e, i) => (i === active ? { ...e, ...part } : e)) })
  }
  async function upload(input: HTMLInputElement) {
    const pick = input.files?.[0]
    input.value = ''
    if (!pick) return
    busy(true)
    try {
      const image = await imageCanvas(pick, 512)
      if (file.current) attach('image', image.toDataURL('image/png'))
    } catch (error) {
      showError(error)
    } finally {
      busy(false)
    }
  }
  function slider(
    name: string,
    value: number,
    a: number,
    b: number,
    change: (n: number) => void,
    unit = '',
    step = 1,
  ) {
    return (
      <label>
        <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {name}
          <bdi dir="ltr">
            {Number(value.toFixed(2))}
            {unit}
          </bdi>
        </span>
        <input
          type="range"
          dir="ltr"
          aria-label={name}
          min={a}
          max={b}
          step={step}
          value={value}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
      </label>
    )
  }
  return (
    <>
      <label>
        {t('تثبيت إضافة جديدة على', 'Anchor new item to')}
        <select
          aria-label={t('نقطة التثبيت', 'Attachment point')}
          value={target}
          onChange={(e) => chooseTarget(Number(e.target.value))}
          data-testid="mt-effect-target"
        >
          <option value={-1}>
            {t('المفصل المحدد', 'Selection')} · {label(joint, en)}
          </option>
          <option value={15}>{t('اليد اليسرى', 'Left hand')}</option>
          <option value={16}>{t('اليد اليمنى', 'Right hand')}</option>
        </select>
      </label>
      <div className="mt-pair">
        {entries.map(([id, ar, english, color, Icon]) => (
          <button
            key={id}
            type="button"
            className="btn"
            data-testid={'mt-' + (id === 'image' ? 'attach' : id)}
            disabled={atLimit || loading}
            onClick={() => (id === 'image' ? file.current?.click() : attach(id))}
          >
            {loading && id === 'image' ? (
              <LoaderCircle className="spin" />
            ) : (
              <Icon size={16} style={id === 'image' ? {} : { color }} />
            )}
            {t(ar, english)}
          </button>
        ))}
      </div>
      <input
        ref={file}
        hidden
        data-testid="mt-accessory"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => upload(e.currentTarget)}
      />
      {atLimit ? (
        <small>
          {t(
            'بلغت الحد الأقصى وهو ٤٨ إضافة. احذف إحداها أولًا.',
            '48 items added. Remove one before adding more.',
          )}
        </small>
      ) : null}
      {effect ? (
        <>
          <div className="mt-row">
            <select
              style={{ minWidth: 0, flex: 1 }}
              data-testid="mt-active-effect"
              value={active}
              onChange={(e) => select(Number(e.target.value))}
              aria-label={t('التأثيرات المثبّتة', 'Attached effects')}
            >
              {attached.map((id, n) => (
                <option key={id} value={id}>
                  {n + 1} · {title(scene.effects[id].kind)} · {label(scene.effects[id].joint, en)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              aria-label={t('إزالة الإضافة', 'Remove item')}
              title={t('إزالة الإضافة', 'Remove item')}
              onClick={() => {
                select(-1)
                update({ ...scene, effects: scene.effects.filter((_, i) => i !== active) })
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <label>
            {t('يتبع', 'Follow')}
            <select value={effect.joint} onChange={(e) => edit({ joint: Number(e.target.value) })}>
              {person.rest.map((_, id) => (
                <option key={id} value={id}>
                  {label(id, en)}
                </option>
              ))}
            </select>
          </label>
          {effect.attachment ? (
            <img
              alt={t('الصورة المرفقة', 'Attached image')}
              width={54}
              height={54}
              style={{ objectFit: 'contain' }}
              src={effect.attachment}
            />
          ) : (
            <label className="mt-row">
              {t('اللون', 'Color')}
              <input type="color" value={effect.color} onChange={(e) => edit({ color: e.target.value })} />
            </label>
          )}
          {slider(
            t('الحجم', 'Size'),
            effect.size,
            2,
            Math.max(window, effect.size),
            (size) => edit({ size }),
            ' px',
          )}
          {slider(
            t('العتامة', 'Opacity'),
            effect.opacity * 100,
            0,
            100,
            (n) => edit({ opacity: n / 100 }),
            '%',
          )}
          {slider(
            t('الدوران', 'Rotation'),
            (effect.angle * 180) / Math.PI,
            -180,
            180,
            (n) => edit({ angle: (n * Math.PI) / 180 }),
            '°',
          )}
          {slider(
            t('الإزاحة الأفقية', 'Horizontal offset'),
            effect.dx,
            -window,
            window,
            (dx) => edit({ dx }),
            ' px',
          )}
          {slider(
            t('الإزاحة الرأسية', 'Vertical offset'),
            effect.dy,
            -window,
            window,
            (dy) => edit({ dy }),
            ' px',
          )}
          <div className="mt-row">
            <Clock3 size={16} />
            {t('مدة الظهور', 'Visibility interval')}
          </div>
          {slider(
            t('البداية', 'Start'),
            effect.start,
            0,
            scene.duration,
            (n) => edit({ start: Math.min(n, effect.end - 0.01) }),
            t(' ث', ' s'),
            0.01,
          )}
          {slider(
            t('النهاية', 'End'),
            effect.end,
            0,
            scene.duration,
            (n) => edit({ end: Math.max(n, effect.start + 0.01) }),
            t(' ث', ' s'),
            0.01,
          )}
          <button type="button" className="btn" onClick={() => edit({ start: 0, end: scene.duration })}>
            {t('إظهار طوال المقطع', 'Show for entire clip')}
          </button>
        </>
      ) : (
        <small>
          {t(
            'اختر مفصلًا ثم أضف تأثيرًا أو صورة شفافة تتبع حركته.',
            'Pick a joint, then add an effect or a transparent image to follow it.',
          )}
        </small>
      )}
    </>
  )
}
