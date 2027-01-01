import { useEffect, useRef, useState } from 'react'
import {
  Grid3X3,
  Image,
  Box,
  Rotate3D,
  RotateCcw,
  BoxSelect,
  Maximize2,
  Minimize2,
  LoaderCircle,
  Camera,
  SunMedium,
  X,
} from 'lucide-react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useLang, num, saveBlob } from './common'

export type SculptMesh = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
type Side = 'front' | 'right' | 'back' | 'left' | 'top' | 'bottom'
const directions: Side[] = ['front', 'right', 'back', 'left', 'top', 'bottom']

// A long lens keeps the depth of a face or product from magnifying its closest features.
export const photoFov = 10
export function studioLights(world: T.Scene) {
  const rig = new T.Group()
  world.add(rig)
  const light = (x: number, y: number, z: number, color: number) => {
    const l = new T.DirectionalLight(color)
    l.position.set(x, y, z)
    rig.add(l)
    return l
  }
  const sky = new T.HemisphereLight(0xfffdfb, 0xf2f1f5, 1.65)
  world.add(sky)
  const key = light(3, 3, 5, 0xfffbf6)
  const fill = light(-4, 1, 1, 0xe9f2ff)
  const rim = light(-2, 2, -4, 0xfff7ec)
  return (direction: number, strength: number) => {
    rig.rotation.y = T.MathUtils.degToRad(direction)
    key.intensity = (1.35 * strength) / 100
    fill.intensity = (0.72 * strength) / 100
    rim.intensity = (0.84 * strength) / 100
    sky.intensity = 1.35 + (0.61 * strength) / 100
  }
}

// Fit the projected vertices, including perspective. A rotated bounding box
// leaves a large empty border around narrow bottles, bowls and rounded objects.
function fitDistance(
  shape: T.BufferGeometry,
  center: T.Vector3,
  yaw: number,
  elevation: number,
  camera: T.PerspectiveCamera,
  width: number,
) {
  const points = shape.getAttribute('position')
  const half = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
  const margin = T.MathUtils.clamp(1 - 136 / width, 0.58, 0.88)
  const horizontal = 1 / (half * camera.aspect * margin)
  const vertical = 1 / (half * 0.84)
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw)
  const ce = Math.cos(elevation),
    se = Math.sin(elevation)
  let distance = 0.3
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i) - center.x,
      y = points.getY(i) - center.y,
      z = points.getZ(i) - center.z
    const right = cy * x - sy * z
    const forward = sy * x + cy * z
    const up = ce * y - se * forward
    const depth = se * y + ce * forward
    distance = Math.max(
      distance,
      depth + Math.max(Math.abs(right) * horizontal, Math.abs(up) * vertical, 0.05),
    )
  }
  return distance
}

type Props = {
  generating: boolean
  model: SculptMesh
  vessel: boolean
  source: string
  views?: File[]
  photoOnly: boolean
  setPhoto: (b: boolean) => void
}

export function ModelStage({ model, vessel, source, views, photoOnly, setPhoto, generating }: Props) {
  const { t, en } = useLang()
  const root = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const spatial = ['ai', 'fusion', 'hull'].includes(model.userData.mode)
  const initialSide = spatial && !vessel ? 'front' : undefined
  const [clay, solid] = useState(false),
    [full, expand] = useState(false),
    [side, orient] = useState<Side | undefined>(initialSide)
  const [wire, lines] = useState(false),
    [spin, rotate] = useState(false),
    [fallback, failure] = useState(false)
  const [settings, setSettings] = useState(false)
  const names = en
    ? ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom']
    : ['أمام', 'يمين', 'خلف', 'يسار', 'أعلى', 'أسفل']
  const [shots, setShots] = useState<string[]>([])
  useEffect(() => {
    if (!views) return
    const urls = views.map((file) => URL.createObjectURL(file))
    setShots(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [views])
  const [power, illuminate] = useState(100),
    [azimuth, direct] = useState(0)
  const [unlit, raw] = useState(false)
  const [backdrop, background] = useState<'studio' | 'pearl' | 'charcoal'>('studio')
  const state = useRef<{
    world: T.Scene
    orbit: OrbitControls
    reset: (side?: Side) => void
    relight: (azimuth: number, power: number) => void
    capture: () => void
    draw: () => void
  } | null>(null)
  const current = useRef(model)
  const rounded = useRef(vessel)
  const edges = useRef(wire)
  current.current = model
  rounded.current = vessel
  edges.current = wire
  useEffect(() => {
    const surface = root.current!
    const world = new T.Scene(),
      camera = new T.PerspectiveCamera(30, 1, 0.01, 100)
    let renderer: T.WebGLRenderer
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
    } catch {
      failure(true)
      return
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    surface.appendChild(renderer.domElement)
    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enablePan = true
    orbit.enableDamping = true
    orbit.minDistance = 0.3
    orbit.maxDistance = 14
    orbit.autoRotateSpeed = 2.8
    orbit.addEventListener('start', () => {
      rotate(false)
      orient(undefined)
    })
    const relight = studioLights(world)
    const tex = document.createElement('canvas')
    tex.width = tex.height = 128
    const ctx = tex.getContext('2d')!
    const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    glow.addColorStop(0, 'rgba(0,0,0,0.43)')
    glow.addColorStop(0.46, 'rgba(0,0,0,0.2)')
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 128, 128)
    const floor = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshBasicMaterial({ map: new T.CanvasTexture(tex), transparent: true, depthWrite: false }),
    )
    floor.rotation.x = -Math.PI / 2
    world.add(floor)
    let frame = 0
    const draw = () => {
      if (!frame && !surface.hidden) frame = requestAnimationFrame(render)
    }
    let chosen: Side | undefined
    const reset = (side?: Side) => {
      chosen = side
      const shape = current.current.geometry
      shape.computeBoundingBox()
      const size = shape.boundingBox!.getSize(new T.Vector3())
      const center = shape.boundingBox!.getCenter(new T.Vector3())
      floor.scale.set(size.x * 1.6, Math.max(size.z * 1.5, 0.35), 1)
      floor.position.set(center.x, shape.boundingBox!.min.y - 0.015, center.z)
      const pot = rounded.current
      camera.fov = side ? photoFov : 30
      camera.updateProjectionMatrix()
      const elevation = side
        ? side === 'top'
          ? Math.PI / 2 - 0.0001
          : side === 'bottom'
            ? -Math.PI / 2 + 0.0001
            : current.current.userData.panelled && side === 'front'
              ? 0.16
              : 0
        : pot
          ? 0.37
          : 0.1
      const yaw = side
        ? side === 'right'
          ? Math.PI / 2
          : side === 'back'
            ? Math.PI
            : side === 'left'
              ? -Math.PI / 2
              : 0
        : pot
          ? 0
          : 0.22
      const distance = fitDistance(
        shape,
        center,
        yaw,
        elevation,
        camera,
        surface.clientWidth || pane.current?.clientWidth || 1,
      )
      // Leave room for the far feet and back when the front is rotated.
      const d = distance * (current.current.userData.panelled && side === 'front' ? 1.075 : 1)
      orbit.enableDamping = false
      orbit.update()
      orbit.enableDamping = true
      orbit.maxDistance = Math.max(14, d * 3)
      camera.far = Math.max(100, orbit.maxDistance * 2)
      camera.updateProjectionMatrix()
      camera.position.set(
        d * Math.sin(yaw) * Math.cos(elevation),
        d * Math.sin(elevation),
        d * Math.cos(yaw) * Math.cos(elevation),
      )
      camera.position.add(center)
      orbit.target.copy(center)
      orbit.update()
      draw()
    }
    let fitted = false
    const resize = new ResizeObserver(() => {
      if (!surface.clientWidth || !surface.clientHeight) return
      const previousAspect = camera.aspect
      camera.aspect = surface.clientWidth / surface.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(surface.clientWidth, surface.clientHeight, false)
      // Keep the inspected angle, pan and zoom across full screen and photo comparison.
      if (!fitted) {
        reset(chosen)
        fitted = true
      } else {
        const scale = Math.min(1, previousAspect) / Math.min(1, camera.aspect)
        camera.position.sub(orbit.target).multiplyScalar(scale).add(orbit.target)
        draw()
      }
    })
    resize.observe(surface)
    orbit.addEventListener('change', draw)
    const capture = () => {
      const original = renderer.getSize(new T.Vector2())
      const gl = renderer.getContext()
      const limit = Math.min(3840, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE))
      const scale = limit / Math.max(1, original.x, original.y)
      const density = renderer.getPixelRatio()
      try {
        renderer.setPixelRatio(1)
        renderer.setSize(Math.round(original.x * scale), Math.round(original.y * scale), false)
        floor.visible = false
        renderer.render(world, camera)
        renderer.domElement.toBlob((b) => {
          if (b) saveBlob(b, 'ERTH-3D-' + limit + 'px.png')
        }, 'image/png')
      } finally {
        renderer.setPixelRatio(density)
        renderer.setSize(original.x, original.y, false)
        draw()
      }
    }
    state.current = { world, orbit, draw, reset, capture, relight }
    function render() {
      frame = 0
      if (surface.hidden) return
      orbit.update()
      floor.visible = camera.position.y > 0.02 && !edges.current
      renderer.render(world, camera)
      if (orbit.autoRotate) draw()
    }
    draw()
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      orbit.dispose()
      floor.geometry.dispose()
      floor.material.map?.dispose()
      floor.material.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      state.current = null
    }
  }, [])
  useEffect(() => {
    const s = state.current
    if (!s) return
    const surface =
      unlit && !clay
        ? new T.MeshBasicMaterial({ map: model.material.map, vertexColors: model.material.vertexColors })
        : model.material.clone()
    if (clay) {
      surface.map = null
      surface.vertexColors = false
      surface.color.set(0xdbc7a7)
    }
    surface.wireframe = wire
    const item = new T.Mesh(model.geometry, surface)
    s.world.add(item)
    s.draw()
    return () => {
      s.world.remove(item)
      surface.dispose()
    }
  }, [model, clay, wire, unlit])
  useEffect(() => {
    state.current?.relight(azimuth, power)
    state.current?.draw()
  }, [azimuth, power])
  useEffect(() => {
    state.current?.reset(initialSide)
    orient(initialSide)
    rotate(false)
  }, [vessel, source, model.userData.mode, initialSide])
  useEffect(() => {
    const s = state.current
    if (!s) return
    s.orbit.autoRotate = spin && !photoOnly
    s.draw()
  }, [spin, photoOnly])
  useEffect(() => {
    const update = () => expand(document.fullscreenElement === pane.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  function angle(value?: Side) {
    setSettings(false)
    rotate(false)
    orient(value)
    if (state.current) {
      state.current.orbit.autoRotate = false
      state.current.reset(value)
    }
  }
  const original = fallback || photoOnly
  const sideIndex = directions.indexOf(side ?? 'front')
  const photoIndex = views && sideIndex < views.length ? sideIndex : 0
  const photoLabel = t('الصورة', 'Photo') + (views ? ' · ' + names[photoIndex] : '')
  return (
    <div
      className="sculpt-stage"
      ref={pane}
      data-testid="3d-stage"
      data-mode={model.userData.mode}
      data-backdrop={backdrop}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && settings) {
          e.preventDefault()
          e.stopPropagation()
          setSettings(false)
        }
      }}
    >
      {generating && (
        <div className="ai-working" role="status">
          <LoaderCircle className="spin" />
          <strong>{t('جارٍ بناء المجسّم', 'Building the model')}</strong>
          <span>{t('ستظهر النتيجة هنا تلقائيًا', 'The result will appear here automatically')}</span>
        </div>
      )}
      <div
        className="sculpt-viewport"
        data-testid="3d-view"
        onPointerDown={() => setSettings(false)}
        ref={root}
        hidden={original}
        aria-label={t('اسحب لتدوير المجسّم', 'Drag the model to rotate')}
      />
      {original && (
        <img
          className="sculpt-original"
          data-testid="source-preview"
          src={(views && shots[photoIndex]) || source}
          alt={photoLabel}
        />
      )}
      <div className="sculpt-stage-head">
        <div className="sculpt-switch">
          <button
            data-testid="show-3d"
            disabled={fallback}
            aria-pressed={!original}
            onClick={() => setPhoto(false)}
          >
            <Box />
            {t('المجسّم', '3D')}
          </button>
          <button
            data-testid="show-source"
            aria-pressed={original}
            onClick={() => {
              setSettings(false)
              setPhoto(true)
            }}
          >
            <Image />
            {photoLabel}
          </button>
        </div>
        <small>
          {!original &&
            (wire
              ? num(model.geometry.index!.count / 3) + ' ' + t('مثلثًا', 'triangles')
              : t('اسحب للتدوير', 'Drag to rotate'))}
        </small>
        <div className="sculpt-switch stage-actions">
          <button
            disabled={original}
            data-testid="studio-3d"
            aria-expanded={settings}
            aria-pressed={settings}
            aria-label={t('إضاءة المشهد والخلفية', 'Studio lights and background')}
            title={t('إضاءة المشهد والخلفية', 'Studio lights and background')}
            onClick={() => setSettings(!settings)}
          >
            <SunMedium />
          </button>
          <button
            disabled={original}
            data-testid="capture-3d"
            onClick={() => state.current?.capture()}
            aria-label={t('تنزيل لقطة شفافة حتى 4K', 'Download transparent PNG up to 4K')}
            title={t('تنزيل لقطة شفافة حتى 4K', 'Download transparent PNG up to 4K')}
          >
            <Camera />
          </button>
          {document.fullscreenEnabled && (
            <button
              onClick={() => (full ? document.exitFullscreen() : pane.current?.requestFullscreen())}
              data-testid="fullscreen-3d"
              aria-label={t('ملء الشاشة', 'Toggle fullscreen')}
              title={t('ملء الشاشة', 'Toggle fullscreen')}
            >
              {full ? <Minimize2 /> : <Maximize2 />}
            </button>
          )}
        </div>
      </div>
      {original && views && (
        <div className="sculpt-switch stage-sides" role="group" aria-label={t('صور الجهات', 'Source photos')}>
          {directions.slice(0, views.length).map((key, i) => (
            <button
              key={key}
              aria-pressed={photoIndex === i}
              data-testid={'photo-' + key}
              onClick={() => angle(key)}
            >
              {names[i]}
            </button>
          ))}
        </div>
      )}
      {fallback ? (
        <p className="sculpt-caption">
          {t(
            'تعذّر عرض المجسّم في هذا المتصفّح. يمكنك حفظه أو تنزيله.',
            'This browser cannot preview the model. You can still save or download it.',
          )}
        </p>
      ) : (
        !original && (
          <>
            {settings && (
              <div
                className="stage-light-settings"
                role="group"
                aria-label={t('إضاءة المشهد', 'Studio lights')}
              >
                <div>
                  <strong>{t('إضاءة المشهد', 'Studio lights')}</strong>
                  <button type="button" onClick={() => setSettings(false)} aria-label={t('إغلاق', 'Close')}>
                    <X />
                  </button>
                </div>
                <label>
                  <input
                    data-testid="unlit-3d"
                    type="checkbox"
                    checked={unlit && !clay}
                    onChange={(e) => {
                      solid(false)
                      raw(e.target.checked)
                    }}
                  />
                  {t('ألوان الصورة دون إضاءة إضافية', 'Colors without studio lights')}
                </label>
                <label className="sculpt-control">
                  <span>
                    {t('اتجاه الضوء', 'Light angle')}
                    <bdi>{azimuth}°</bdi>
                  </span>
                  <input
                    data-testid="angle-light-3d"
                    type="range"
                    dir="ltr"
                    min="-180"
                    max="180"
                    value={azimuth}
                    disabled={unlit && !clay}
                    onChange={(e) => direct(+e.target.value)}
                  />
                </label>
                <label className="sculpt-control">
                  <span>
                    {t('شدّة الضوء', 'Intensity')}
                    <bdi>{power}%</bdi>
                  </span>
                  <input
                    data-testid="intensity-3d"
                    type="range"
                    dir="ltr"
                    min="0"
                    max="180"
                    value={power}
                    disabled={unlit && !clay}
                    onChange={(e) => illuminate(+e.target.value)}
                  />
                </label>
                <div className="stage-swatches">
                  <span>{t('خلفية المعاينة', 'Preview backdrop')}</span>
                  {(['studio', 'pearl', 'charcoal'] as const).map((id, i) => (
                    <button
                      key={id}
                      data-testid={'backdrop-' + id}
                      title={t(['استوديو', 'فاتحة', 'داكنة'][i], ['Studio', 'Light', 'Dark'][i])}
                      aria-label={t(['استوديو', 'فاتحة', 'داكنة'][i], ['Studio', 'Light', 'Dark'][i])}
                      data-color={id}
                      aria-pressed={backdrop === id}
                      onClick={() => background(id)}
                    />
                  ))}
                </div>
                <button
                  className="textlink"
                  onClick={() => {
                    direct(0)
                    illuminate(100)
                    raw(false)
                    background('studio')
                  }}
                >
                  {t('استعادة الإضاءة والخلفية', 'Reset lighting & backdrop')}
                </button>
              </div>
            )}
            <div className="sculpt-switch stage-sides">
              {directions.map((key, i) => (
                <button
                  key={key}
                  aria-pressed={side === key && !spin}
                  data-testid={'view-' + key}
                  onClick={() => angle(key)}
                >
                  {names[i]}
                </button>
              ))}
            </div>
            <div className="sculpt-switch sculpt-tools">
              <button
                data-testid="spin-3d"
                aria-pressed={spin}
                onClick={() => {
                  rotate(!spin)
                  orient(undefined)
                }}
              >
                <Rotate3D />
                {spin ? t('إيقاف', 'Stop') : t('دوران', 'Rotate')}
              </button>
              <button data-testid="wire-3d" aria-pressed={wire} onClick={() => lines(!wire)}>
                <Grid3X3 />
                {t('الشبكة', 'Wireframe')}
              </button>
              <button data-testid="clay-3d" aria-pressed={clay} onClick={() => solid(!clay)}>
                <BoxSelect />
                {t('بلا ألوان', 'Clay')}
              </button>
              <button
                title={t('إعادة الزاوية', 'Reset view')}
                aria-label={t('إعادة الزاوية', 'Reset view')}
                onClick={() => {
                  angle(initialSide)
                  lines(false)
                  solid(false)
                }}
              >
                <RotateCcw />
              </button>
            </div>
          </>
        )
      )}
    </div>
  )
}
