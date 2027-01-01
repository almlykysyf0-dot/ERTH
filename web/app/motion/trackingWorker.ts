import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  PoseLandmarker,
  type MPMask,
} from '@mediapipe/tasks-vision'
import {
  trackingModels,
  type FrameRequest,
  type FrameReply,
  type Person,
  type Point,
  type TrackingOptions,
} from './trackingModels'

const origin = self.location.origin
const base = origin + '/pose/'
const peopleLimit = 4
let assets: ReturnType<typeof FilesetResolver.forVisionTasks> | undefined
let body: PoseLandmarker | undefined
let hands: HandLandmarker | undefined
let face: FaceLandmarker | undefined
let video = false,
  mask = false,
  lastTime = -1

async function verifiedModel(key: keyof typeof trackingModels) {
  const { path, size, hash } = trackingModels[key]
  const response = await fetch(base + path, { mode: 'same-origin', redirect: 'error' })
  if (!response.ok) throw Error('Local model missing: ' + key)
  const data = await response.arrayBuffer()
  if (data.byteLength !== size) throw Error('Invalid model length: ' + key)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== hash)
    throw Error('Invalid model hash: ' + key)
  return { modelAssetBuffer: new Uint8Array(data), delegate: 'CPU' as const }
}

async function prepare(options: TrackingOptions) {
  const wasm = await (assets ??= FilesetResolver.forVisionTasks(base.slice(0, -1)))
  if (video !== !!options.video) {
    video = !!options.video
    lastTime = -1
    body?.close()
    body = undefined
  }
  // Extra detectors operate on the requested still frame. Do not keep memory
  // reserved for either when the next job only needs the body.
  if (!options.face) {
    face?.close()
    face = undefined
  }
  if (!options.hands) {
    hands?.close()
    hands = undefined
  }
  if (!body) {
    mask = !!options.mask
    body = await PoseLandmarker.createFromOptions(wasm, {
      baseOptions: await verifiedModel('body'),
      runningMode: video ? 'VIDEO' : 'IMAGE',
      numPoses: peopleLimit,
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.4,
      outputSegmentationMasks: mask,
    })
  } else if (mask !== !!options.mask) {
    mask = !!options.mask
    await body.setOptions({ outputSegmentationMasks: mask })
  }
  return body
}

function points(src: Point[]) {
  return src.map(({ x, y, z, visibility }) => ({ x, y, z, visibility }))
}

// Body z in normalized image space can be several times longer than
// the corresponding projected limb. Fit the metric skeleton to the visible
// bone lengths while retaining pixel-accurate x/y from the photograph.
function bodyPoints(src: Point[], world: Point[] | undefined, aspect: number) {
  const projected = points(src)
  if (world?.length !== src.length || world.some((p) => !Number.isFinite(p.x + p.y + p.z))) return projected
  const ratios: number[] = []
  for (const [i, j] of [
    [11, 12],
    [11, 23],
    [12, 24],
    [11, 13],
    [12, 14],
    [13, 15],
    [14, 16],
    [23, 25],
    [24, 26],
    [25, 27],
    [26, 28],
  ]) {
    const a = src[i],
      b = src[j],
      u = world[i],
      v = world[j]
    if (Math.min(a.visibility ?? 1, b.visibility ?? 1) < 0.45) continue
    const size = Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z)
    if (size > 0.05) ratios.push(Math.hypot(a.x - b.x, (a.y - b.y) * aspect) / size)
  }
  if (ratios.length < 2) return projected
  ratios.sort((a, b) => a - b)
  const scale = ratios[Math.floor((ratios.length - 1) * 0.68)]
  const origin = (world[23].z + world[24].z) * 0.5
  return projected.map((p, i) => ({ ...p, z: (world[i].z - origin) * scale }))
}

function maskImage(source: MPMask, width: number, height: number) {
  const data = source.getAsFloat32Array()
  const surface = new OffscreenCanvas(source.width, source.height)
  const context = surface.getContext('2d')!
  const out = context.createImageData(surface.width, surface.height)
  out.data.fill(255)
  for (let i = 0; i < data.length; i++) {
    const a = Math.max(0, Math.min(1, (data[i] - 0.24) / 0.52))
    out.data[i * 4 + 3] = 255 * a * a * (3 - 2 * a)
  }
  context.putImageData(out, 0, 0)
  if (source.width === width && source.height === height) return surface.transferToImageBitmap()
  const result = new OffscreenCanvas(width, height)
  result.getContext('2d')!.drawImage(surface, 0, 0, width, height)
  return result.transferToImageBitmap()
}

function associate(people: Person[], parts: Point[][], kind: 'hands' | 'face', frame: ImageBitmap) {
  const slots = kind === 'hands' ? (['left', 'right'] as const) : (['face'] as const)
  const candidates = []
  const dist = (a: Point, b: Point) => Math.hypot((a.x - b.x) * frame.width, (a.y - b.y) * frame.height)
  for (const person of people) {
    const shoulder = dist(person.body[11], person.body[12])
    for (const slot of slots) {
      const anchor = person.body[slot === 'left' ? 15 : slot === 'right' ? 16 : 0]
      const maxDistance = Math.max(Math.min(frame.width, frame.height) * 0.07, shoulder * 0.46)
      for (const part of parts) {
        const distance = dist(anchor, part[kind === 'face' ? 1 : 0])
        if (distance < maxDistance) candidates.push({ person, slot, part, distance })
      }
    }
  }
  const used = new Set<Point[]>()
  for (const { person, slot, part } of candidates.sort((a, b) => a.distance - b.distance)) {
    if (person[slot] || used.has(part)) continue
    // PoseLandmarker provides per-point visibility. The face and hand
    // detectors return zeros for this unset field, not measured occlusion.
    person[slot] = part.map(({ x, y, z }) => ({ x, y, z }))
    used.add(part)
  }
}

function localDetail(
  person: Person,
  slot: 'face' | 'left' | 'right',
  frame: ImageBitmap,
  locate: (crop: OffscreenCanvas) => Point[][],
) {
  if (person[slot]) return
  const part = person.body
  const side = slot === 'right' ? 1 : 0
  const face = slot === 'face'
  const anchor = part[face ? 0 : 15 + side]
  if ((anchor.visibility ?? 0) < 0.47 || anchor.x < 0 || anchor.y < 0 || anchor.x >= 1 || anchor.y >= 1)
    return
  const { width: w, height: h } = frame
  const span = (i: number, j: number) => Math.hypot((part[i].x - part[j].x) * w, (part[i].y - part[j].y) * h)
  const size = Math.round(
    face
      ? Math.max(span(7, 8) * 3.4, span(2, 5) * 6.6, span(11, 12) * 1.24)
      : Math.max(span(15 + side, 19 + side) * 4.5, span(13 + side, 15 + side) * 1.27),
  )
  if (size < 48 || size > Math.max(w, h) * 0.85) return
  const tip = part[face ? 0 : 19 + side]
  const x = ((anchor.x + tip.x) / 2) * w - size / 2
  const y = ((anchor.y + tip.y) / 2) * h - size / 2
  const crop = new OffscreenCanvas(320, 320)
  const ctx = crop.getContext('2d')!
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 320, 320)
  ctx.drawImage(frame, x, y, size, size, 0, 0, 320, 320)
  let best = 0.31
  for (const candidate of locate(crop)) {
    const center = candidate[face ? 1 : 0]
    const error = Math.hypot(center.x - (anchor.x * w - x) / size, center.y - (anchor.y * h - y) / size)
    if (error >= best) continue
    best = error
    person[slot] = candidate.map((p) => ({
      x: (x + p.x * size) / w,
      y: (y + p.y * size) / h,
      z: (p.z * size) / w,
    }))
  }
}

function findBodies(pose: PoseLandmarker, original: ImageBitmap) {
  // The WASM CPU path aligns float mask rows to 16 bytes. An unaligned width
  // triggers a fatal check in ImageFrame::SetAlignmentPaddingAreas on some
  // builds. Resample a few columns, preserving normalised landmark positions.
  let frame = original
  if (mask && original.width % 4 !== 0) {
    const staging = new OffscreenCanvas(Math.ceil(original.width / 4) * 4, original.height)
    staging.getContext('2d')!.drawImage(original, 0, 0, staging.width, staging.height)
    frame = staging.transferToImageBitmap()
  }
  try {
    return video ? pose.detectForVideo(frame, lastTime) : pose.detect(frame)
  } finally {
    if (frame !== original) frame.close()
  }
}

async function track({ frame, options, time }: FrameRequest) {
  const pose = await prepare(options)
  lastTime = Math.max(lastTime + 1, Math.round(time))
  const result = findBodies(pose, frame)
  const found: (Person & { mask?: ImageBitmap })[] = []
  try {
    for (const [i, landmarks] of result.landmarks.entries()) {
      if (landmarks.length !== 33 || !landmarks.every((p) => Number.isFinite(p.x + p.y + p.z))) continue
      const seg = result.segmentationMasks?.[i]
      found.push({
        body: bodyPoints(landmarks, result.worldLandmarks[i], frame.height / frame.width),
        mask: seg ? maskImage(seg, frame.width, frame.height) : undefined,
      })
    }
  } finally {
    result.close()
  }
  if (!found.length) return found
  const wasm = (await assets)!
  if (options.hands) {
    hands ??= await HandLandmarker.createFromOptions(wasm, {
      baseOptions: await verifiedModel('hands'),
      numHands: peopleLimit * 2,
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.45,
    })
    associate(found, hands.detect(frame).landmarks, 'hands', frame)
    if (!video)
      for (const person of found) {
        for (const slot of ['left', 'right'] as const)
          localDetail(person, slot, frame, (crop) => hands!.detect(crop).landmarks)
      }
  }
  if (options.face) {
    face ??= await FaceLandmarker.createFromOptions(wasm, {
      baseOptions: await verifiedModel('face'),
      numFaces: peopleLimit,
      minFaceDetectionConfidence: 0.4,
      minFacePresenceConfidence: 0.4,
    })
    associate(found, face.detect(frame).faceLandmarks, 'face', frame)
    if (!video)
      for (const person of found)
        localDetail(person, 'face', frame, (crop) => face!.detect(crop).faceLandmarks)
  }
  return found
}

async function run(request: FrameRequest) {
  const { id, frame } = request
  try {
    const subjects = await track(request)
    const loaded: (keyof typeof trackingModels)[] = ['body']
    if (hands) loaded.push('hands')
    if (face) loaded.push('face')
    self.postMessage({ id, subjects, loaded } satisfies FrameReply, {
      transfer: subjects.flatMap((s) => (s.mask ? [s.mask] : [])),
    })
  } catch (e) {
    self.postMessage({ id, error: String(e) } satisfies FrameReply)
  } finally {
    frame.close()
  }
}

let queue = Promise.resolve()
self.onmessage = (event: MessageEvent<FrameRequest>) => {
  queue = queue.then(() => run(event.data))
}
