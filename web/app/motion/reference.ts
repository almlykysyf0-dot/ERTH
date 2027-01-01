import { detect, type Detection } from './tracking'
import type { Key } from './clips'
import { makeRig } from './rig'

type Extraction = {
  start: number
  end: number
  fps: number
  person: number
  hands: boolean
  face: boolean
  signal: AbortSignal
  progress: (value: number) => void
}

function aborted() {
  return new DOMException('Cancelled', 'AbortError')
}

function wait(
  video: HTMLVideoElement,
  name: 'loadeddata' | 'seeked',
  start: () => void,
  signal?: AbortSignal,
) {
  return new Promise<void>((ok, fail) => {
    if (signal?.aborted) return fail(aborted())
    const failed = () => finish(Error('video'))
    const ready = () => finish()
    const stop = () => finish(aborted())
    const timeout = setTimeout(failed, 20000)
    function finish(e?: Error) {
      clearTimeout(timeout)
      video.removeEventListener(name, ready)
      video.removeEventListener('error', failed)
      signal?.removeEventListener('abort', stop)
      if (e) fail(e)
      else ok()
    }
    video.addEventListener(name, ready)
    video.addEventListener('error', failed)
    signal?.addEventListener('abort', stop)
    try {
      start()
    } catch {
      failed()
    }
  })
}

async function seek(video: HTMLVideoElement, time: number, signal?: AbortSignal) {
  if (signal?.aborted) throw aborted()
  if (video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime - time) < 0.0001) return
  await wait(
    video,
    'seeked',
    () => {
      video.currentTime = time
    },
    signal,
  )
}

export async function videoSource(file: File): Promise<HTMLVideoElement> {
  if (!file.size || !(file.type.startsWith('video/') || /\.(mp4|m4v|webm|mov|ogv)$/i.test(file.name)))
    throw Error('video')
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  try {
    await wait(video, 'loadeddata', () => {
      video.src = url
    })
    // MediaRecorder's seekable WebM output can omit the initial duration.
    if (video.duration === Infinity) {
      await seek(video, 1e8)
      await seek(video, 0)
    }
    if (
      !Number.isFinite(video.duration) ||
      video.duration <= 0 ||
      video.videoWidth * video.videoHeight > 33554432 ||
      Math.min(video.videoWidth, video.videoHeight) < 16
    )
      throw Error('video')
    return video
  } catch (e) {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
    throw e
  }
}

function trackCost(current: Key, previous: Key, previous2?: Key) {
  // Follow visible torso landmarks, not the order returned by the detector.
  // A bounded velocity prediction reduces identity swaps in a crossing.
  const dt = current.time - previous.time
  const ahead = previous2 ? Math.min(1.5, dt / Math.max(0.001, previous.time - previous2.time)) : 0
  const span = (k: Key, i: number, j: number) =>
    Math.hypot(k.pose[i].x - k.pose[j].x, k.pose[i].y - k.pose[j].y)
  const scale = (k: Key) => Math.max(1, span(k, 11, 12), span(k, 75, 78), span(k, 23, 24))
  const size = scale(previous)
  let errors = 0,
    total = 0
  for (const joint of [0, 11, 12, 23, 24, 13, 14, 25, 26]) {
    const a = previous.pose[joint],
      b = current.pose[joint],
      prior = previous2?.pose[joint] ?? a
    const trust = Math.min(a.visibility ?? 1, b.visibility ?? 1)
    if (trust < 0.2) continue
    const w = trust * (joint === 13 || joint === 14 || joint >= 25 ? 0.4 : 1)
    const distance = Math.hypot(b.x - a.x - (a.x - prior.x) * ahead, b.y - a.y - (a.y - prior.y) * ahead)
    errors += w * Math.min(4, distance / size)
    total += w
  }
  if (total < 0.5) return Infinity
  return errors / total + 0.26 * Math.abs(Math.log(scale(current) / size))
}

/** Extract one character with bounded frame memory. Holes are left for the
 * caller's interpolation and stabilization code, never replaced by fake poses. */
export async function extract(video: HTMLVideoElement, o: Extraction): Promise<Key[]> {
  const { signal, progress, fps, person } = o
  const width = video.videoWidth,
    height = video.videoHeight
  const start = Math.max(o.start, 0),
    end = Math.min(o.end, video.duration)
  if (
    ![start, end, fps].every(Number.isFinite) ||
    start >= end ||
    fps <= 0 ||
    fps > 120 ||
    !Number.isInteger(person) ||
    person < 0 ||
    !width ||
    !height
  )
    throw Error('video')
  const count = Math.ceil((end - start) * fps - 1e-7)
  if (count > 18000) throw Error('limit')
  const keys: Key[] = []
  const savedTime = video.currentTime
  video.pause()
  progress(0)
  try {
    for (let i = 0; i < count; i++) {
      if (signal.aborted) throw aborted()
      const time = i / fps
      await seek(video, start + time, signal)
      if (signal.aborted) throw aborted()
      const people = await detect(video, { video: true, hands: o.hands, face: o.face })
      if (signal.aborted) throw aborted()
      const key = (p: Detection): Key => ({ time, pose: makeRig(p, width, height) })
      const previous = keys.at(-1)
      if (!previous) {
        if (people[person]) keys.push(key(people[person]))
      } else {
        let limit = 0.77 + Math.min(1.2, (time - previous.time) * 1.65)
        let best: Key | undefined
        for (const detected of people) {
          const candidate = key(detected)
          const score = trackCost(candidate, previous, keys.at(-2))
          if (score < limit) {
            limit = score
            best = candidate
          }
        }
        if (best) keys.push(best)
      }
      progress(Math.round((100 * (i + 1)) / count))
    }
  } finally {
    if (!signal.aborted && video.currentSrc && !video.error) video.currentTime = savedTime
  }
  return keys
}
