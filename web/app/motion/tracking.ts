import { trackingModels, type TrackingOptions, type Person, type FrameReply } from './trackingModels'

export { trackingModels, type TrackingOptions, type Point } from './trackingModels'
export type Detection = Person & { mask?: HTMLCanvasElement }

let worker: Worker | undefined
let sequence = 0
let epoch = 0
let loaded: (keyof typeof trackingModels)[] = []
let idle: number | undefined
const pending = new Map<
  number,
  { ok: (value: Detection[]) => void; fail: (reason: Error) => void; timer: number }
>()

export function trackingStatus() {
  return {
    loaded: [...loaded],
    pending: pending.size,
    bytes: loaded.reduce((n, key) => n + trackingModels[key].size, 0),
  }
}

function shutdown(reason: Error) {
  epoch++
  clearTimeout(idle)
  worker?.terminate()
  worker = undefined
  loaded = []
  for (const request of pending.values()) {
    clearTimeout(request.timer)
    request.fail(reason)
  }
  pending.clear()
}

export function release() {
  shutdown(new DOMException('Cancelled', 'AbortError'))
}

function receive(event: MessageEvent<FrameReply>) {
  const { id, subjects, error } = event.data
  const request = pending.get(id)
  try {
    if (!request) return
    clearTimeout(request.timer)
    pending.delete(id)
    if (error || !subjects) {
      console.error('[Motion tracking]', error)
      shutdown(new Error('tracking'))
      request.fail(new Error('tracking'))
      return
    }
    loaded = event.data.loaded || []
    request.ok(
      subjects.map(({ mask, ...joints }) => {
        if (!mask) return joints
        const canvas = document.createElement('canvas')
        canvas.width = mask.width
        canvas.height = mask.height
        const context = canvas.getContext('2d')
        if (!context) throw Error('tracking')
        context.drawImage(mask, 0, 0)
        return { ...joints, mask: canvas }
      }),
    )
  } catch (e) {
    request?.fail(e instanceof Error ? e : Error('tracking'))
  } finally {
    subjects?.forEach((person) => person.mask?.close())
    if (!pending.size && worker) idle = window.setTimeout(release, 45000)
  }
}

/** One dedicated worker owns all loaded models. Only the chosen frame crosses the thread boundary. */
export async function detect(
  image: HTMLCanvasElement | HTMLVideoElement,
  options: TrackingOptions = {},
): Promise<Detection[]> {
  const isVideo = image instanceof HTMLVideoElement
  const width = isVideo ? image.videoWidth : image.width
  const height = isVideo ? image.videoHeight : image.height
  if (!width || !height || !window.Worker || !window.createImageBitmap) throw Error('tracking')
  clearTimeout(idle)
  const generation = epoch
  const maxSide = options.video ? 768 : 1536
  const ratio = Math.min(1, maxSide / Math.max(width, height))
  const frame = await createImageBitmap(
    image,
    ratio < 1
      ? {
          resizeWidth: Math.max(1, Math.round(width * ratio)),
          resizeHeight: Math.max(1, Math.round(height * ratio)),
          resizeQuality: 'high',
        }
      : {},
  )
  if (epoch !== generation) {
    frame.close()
    throw new DOMException('Cancelled', 'AbortError')
  }
  return new Promise((ok, fail) => {
    const id = ++sequence
    try {
      if (!worker) {
        worker = new Worker('/pose/tracker.js', { name: 'ERTH local tracking' })
        worker.onmessage = receive
        worker.onerror = worker.onmessageerror = () => shutdown(Error('tracking'))
      }
      clearTimeout(idle)
      const timer = window.setTimeout(() => shutdown(Error('tracking')), 45000)
      pending.set(id, { ok, fail, timer })
      worker.postMessage(
        { id, frame, options, time: isVideo ? Math.round(image.currentTime * 1000) : performance.now() },
        [frame],
      )
    } catch {
      frame.close()
      shutdown(Error('tracking'))
      fail(Error('tracking'))
    }
  })
}
