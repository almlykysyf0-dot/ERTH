import { ensure, api } from '../common'
import { parents, makeRig, type Pose, type Pt } from './rig'
import type { Key } from './clips'
import { detect } from './tracking'

export type Paint = { x: number; y: number; radius: number; index: number; strength: number }
export type Actor = { rest: Pose; keys: Key[]; locks: number[]; visible: boolean; paint: Paint[] }
export type Fx = {
  joint: number
  kind: string
  size: number
  opacity: number
  color: string
  start: number
  end: number
  angle: number
  dx: number
  dy: number
  attachment?: string
}
export type View = { time: number; zoom: number; rotation: number; x: number; y: number }
export type Scene = {
  flat?: boolean
  actors: Actor[]
  effects: (Fx & { actor: number })[]
  duration: number
  smooth: boolean
  background: string
  camera: View[]
  reference: Key[]
  fps: number
}
export type Sources = {
  original: HTMLCanvasElement
  layers: HTMLCanvasElement[]
  background?: HTMLCanvasElement
  replacement?: HTMLCanvasElement
}
export const canvas = (w: number, h: number) =>
  Object.assign(document.createElement('canvas'), { width: w, height: h })
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
export const blob = (image: HTMLCanvasElement, mime = 'image/png', quality = 0.96) =>
  new Promise<Blob>((ok, bad) =>
    image.toBlob((file) => (file ? ok(file) : bad(Error('format'))), mime, quality),
  )
export async function imageCanvas(file: Blob, limit = 2048) {
  if (!file.size || file.size > 64 * 1024 * 1024 || !/^image\/(png|jpeg|webp|bmp)$/.test(file.type))
    throw Error('format')
  const img = await createImageBitmap(file)
  try {
    if (img.width * img.height > 36000000 || Math.min(img.width, img.height) < 16) throw Error('limit')
    const factor = Math.min(1, limit / Math.max(img.width, img.height))
    const c = canvas(Math.round(img.width * factor), Math.round(img.height * factor))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c
  } finally {
    img.close()
  }
}
export async function restore(image: HTMLCanvasElement, method: 'clean' | 'detail', signal?: AbortSignal) {
  await ensure()
  const body = new FormData()
  body.set('file', await blob(image), 'frame.png')
  body.set('method', method)
  return api('photo/motion-background', 'POST', body, true, signal) as Promise<Blob>
}
export const createActor = (p: Pose): Actor => ({
  rest: p,
  keys: [{ time: 0, pose: p }],
  locks: [],
  visible: true,
  paint: [],
})
export const initial = (actors: Actor[]): Scene => ({
  actors,
  effects: [],
  duration: 3,
  smooth: true,
  background: 'transparent',
  camera: [],
  reference: [],
  fps: 24,
})

export async function prepare(original: HTMLCanvasElement, signal: AbortSignal) {
  const { width: w, height: h } = original
  const detections = await detect(original, { hands: true, face: true, mask: true })
  if (!detections.length) throw Error('no-body')
  const actors: Actor[] = [],
    layers: HTMLCanvasElement[] = []
  const back = canvas(w, h),
    bc = back.getContext('2d')!
  bc.drawImage(original, 0, 0)
  bc.globalCompositeOperation = 'destination-out'
  const sample = canvas(80, 80),
    ctx = sample.getContext('2d')!
  ctx.drawImage(original, 0, 0, 80, 80)
  const alpha = ctx.getImageData(0, 0, 80, 80).data
  let clear = 0
  for (let i = 3; i < alpha.length; i += 4) if (alpha[i] < 45) clear++
  const isolated = clear > (alpha.length / 4) * 0.06
  for (const subject of detections) {
    const layer = canvas(w, h),
      lc = layer.getContext('2d')!
    lc.drawImage(original, 0, 0)
    if (subject.mask && (!isolated || detections.length > 1)) {
      lc.globalCompositeOperation = 'destination-in'
      lc.drawImage(subject.mask, 0, 0, w, h)
      lc.globalCompositeOperation = 'source-over'
    }
    layers.push(layer)
    bc.drawImage(layer, 0, 0)
    const rig = makeRig(subject, w, h)
    // A segmentation mask can omit a fingertip. Clear the tracked fingers
    // from the background plate too, without changing the actor alpha.
    bc.lineCap = 'round'
    bc.lineWidth = clamp(Math.hypot(rig[11].x - rig[12].x, rig[11].y - rig[12].y) * 0.105, 3, w * 0.065)
    bc.beginPath()
    for (let j = 33; j < 75; j++) {
      const a = rig[j],
        b = rig[parents[j]]
      if ((a.visibility ?? 1) < 0.6 || (b.visibility ?? 1) < 0.6) continue
      bc.moveTo(a.x, a.y)
      bc.lineTo(b.x, b.y)
    }
    bc.stroke()
    actors.push(createActor(rig))
  }
  const src: Sources = { original, layers }
  const scene = initial(actors)
  let warning = ''
  if (!isolated && detections.every((d) => d.mask)) {
    try {
      src.background = await imageCanvas(await restore(back, 'clean', signal))
      scene.background = 'scene'
    } catch {
      warning = 'fill'
    }
  }
  return { src, scene, warning }
}

const asURL = (c: HTMLCanvasElement) =>
  blob(c).then(
    (b) =>
      new Promise<string>((ok, bad) => {
        const r = new FileReader()
        r.onload = () => ok(String(r.result))
        r.onerror = bad
        r.readAsDataURL(b)
      }),
  )
export async function pack(src: Sources) {
  return {
    original: await asURL(src.original),
    layers: await Promise.all(src.layers.map(asURL)),
    background: src.background ? await asURL(src.background) : undefined,
    replacement: src.replacement ? await asURL(src.replacement) : undefined,
  }
}
export type Assets = Awaited<ReturnType<typeof pack>>
export type Project = { version: 1; name: string; assets: Assets; scene: Scene; history: Scene[] }
function check(ok: boolean) {
  if (!ok) throw Error('project')
}
const legal = (n: number) => Number.isFinite(n) && Math.abs(n) <= 100000
const validPose = (p: Pose) =>
  Array.isArray(p) && p.length === parents.length && p.every((p) => legal(p.x) && legal(p.y) && legal(p.z))
export function validKeys(k: Key[]) {
  return (
    Array.isArray(k) &&
    k.length <= 1801 &&
    k.every(
      (item, i) =>
        legal(item.time) &&
        item.time >= 0 &&
        item.time <= 60 &&
        (!i || k[i - 1].time < item.time) &&
        validPose(item.pose),
    )
  )
}
function validate(s: Scene) {
  check(
    Array.isArray(s.actors) &&
      s.actors.length > 0 &&
      s.actors.length <= 6 &&
      legal(s.duration) &&
      s.duration >= 0.1 &&
      s.duration <= 60 &&
      Number.isInteger(s.fps) &&
      s.fps >= 1 &&
      s.fps <= 60,
  )
  for (const a of s.actors) {
    check(
      validPose(a.rest) &&
        validKeys(a.keys) &&
        a.keys.length > 0 &&
        Array.isArray(a.paint) &&
        a.paint.length <= 2000 &&
        Array.isArray(a.locks) &&
        a.locks.every((i) => Number.isInteger(i) && !!a.rest[i]),
    )
    check(
      a.paint.every(
        (p) =>
          [p.x, p.y, p.radius, p.strength].every(legal) &&
          p.radius > 0 &&
          p.radius <= 450 &&
          Number.isInteger(p.index) &&
          !!a.rest[p.index],
      ),
    )
  }
  check(
    validKeys(s.reference) &&
      Array.isArray(s.camera) &&
      s.camera.length <= 2000 &&
      s.camera.every(
        (k) => [k.time, k.zoom, k.rotation, k.x, k.y].every(legal) && k.zoom > 0 && k.zoom <= 10,
      ),
  )
  check(
    typeof s.background === 'string' && /^(scene|transparent|replace|#[0-9a-fA-F]{6})$/.test(s.background),
  )
  check(
    Array.isArray(s.effects) &&
      s.effects.length <= 48 &&
      s.effects.every(
        (f) =>
          [f.start, f.end, f.size, f.angle, f.opacity, f.dx, f.dy].every(legal) &&
          f.size > 0 &&
          f.size <= 2048 &&
          Number.isInteger(f.actor) &&
          Number.isInteger(f.joint) &&
          !!s.actors[f.actor]?.rest[f.joint] &&
          typeof f.color === 'string' &&
          (!f.attachment || /^data:image\/png;base64,/.test(f.attachment)),
      ),
  )
}
export async function unpack(p: Project) {
  check(p.version === 1 && typeof p.name === 'string' && Array.isArray(p.history) && p.history.length <= 6)
  validate(p.scene)
  for (const s of p.history) {
    validate(s)
    check(s.actors.length === p.scene.actors.length)
  }
  const load = async (s: string) => {
    check(typeof s === 'string' && s.length < 32000000 && s.startsWith('data:image/png;base64,'))
    return imageCanvas(await (await fetch(s)).blob())
  }
  check(p.assets.layers.length === p.scene.actors.length)
  const src: Sources = {
    original: await load(p.assets.original),
    layers: await Promise.all(p.assets.layers.map(load)),
  }
  check(src.layers.every((l) => l.width === src.original.width && l.height === src.original.height))
  if (p.assets.background) src.background = await load(p.assets.background)
  if (p.assets.replacement) src.replacement = await load(p.assets.replacement)
  return src
}
export async function draft(value?: Project | null) {
  return new Promise<Project | undefined>((ok, fail) => {
    const req = indexedDB.open('erth-motion-v1', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('projects')
    req.onerror = () => fail(Error('project'))
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction('projects', value === undefined ? 'readonly' : 'readwrite'),
        store = tx.objectStore('projects')
      const op =
        value === undefined
          ? store.get('recovery')
          : value === null
            ? store.delete('recovery')
            : store.put(value, 'recovery')
      tx.oncomplete = () => {
        db.close()
        ok(value === undefined ? op.result : undefined)
      }
      tx.onabort = () => {
        db.close()
        fail(Error('project'))
      }
    }
  })
}
export function setKey(keys: Key[], time: number, pose: Pose) {
  return [...keys.filter((k) => Math.abs(k.time - time) > 0.001), { time, pose }].sort(
    (a, b) => a.time - b.time,
  )
}
export function cameraAt(camera: View[], time: number): View {
  if (!camera.length) return { time, zoom: 1, x: 0, y: 0, rotation: 0 }
  const i = camera.findIndex((v) => v.time >= time)
  if (i < 1) return { ...camera[i < 0 ? camera.length - 1 : 0], time }
  const a = camera[i - 1],
    b = camera[i],
    mix = (key: keyof View) =>
      a[key] + (b[key] - a[key]) * clamp((time - a.time) / Math.max(0.001, b.time - a.time), 0, 1)
  return { time, x: mix('x'), y: mix('y'), zoom: mix('zoom'), rotation: mix('rotation') }
}
export const manualPoints = [0, 11, 13, 15, 12, 14, 16, 23, 25, 27, 24, 26, 28]
export function manualPose(points: Pt[], width: number, height: number) {
  const body = Array.from({ length: 33 }, (_, i) => {
    const copy = i < 11 ? 0 : i < 23 ? (i % 2 === 1 ? 15 : 16) : i % 2 === 1 ? 27 : 28
    const exact = manualPoints.indexOf(i),
      p = points[exact >= 0 ? exact : manualPoints.indexOf(copy)]
    return { x: p.x / width, y: p.y / height, z: 0, visibility: exact >= 0 ? 1 : 0.2 }
  })
  return makeRig({ body }, width, height)
}
