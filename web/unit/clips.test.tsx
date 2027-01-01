import { expect, test } from 'vitest'
import { makeRig, parents, type Pose } from '../app/motion/rig'
import { preset, parseMotion, retarget, sample, sequence, stabilize } from '../app/motion/clips'
import { exportMotion, importBVH } from '../app/motion/motionExport'
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js'

function figure() {
  const body = Array.from({ length: 33 }, (_, i) => ({
    x: 0.5 + Math.cos(i * 1.2) * 0.035,
    y: 0.12 + 0.003 * i,
    z: 0.01 * Math.sin(i),
    visibility: 1,
  }))
  for (let i = 0; i < 2; i++) {
    const sign = 1 - 2 * i
    for (const [j, x, y] of [
      [11, 0.15, 0.24],
      [13, 0.19, 0.34],
      [15, 0.22, 0.46],
      [17, 0.24, 0.53],
      [19, 0.22, 0.53],
      [21, 0.2, 0.49],
      [23, 0.094, 0.5],
      [25, 0.08, 0.7],
      [27, 0.1, 0.93],
      [29, 0.11, 0.95],
      [31, 0.15, 0.96],
    ]) {
      body[i + j] = { x: 0.5 + x * sign, y, z: 0, visibility: 1 }
    }
  }
  return makeRig({ body }, 500, 700)
}
function length(pose: Pose, i: number) {
  const a = pose[i],
    b = pose[parents[i]]
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}
function data(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(fr.result as ArrayBuffer)
    fr.onerror = () => reject(fr.error)
    fr.readAsArrayBuffer(blob)
  })
}
test('Arabic/English movement commands become editable continuous sequences', () => {
  const p = figure(),
    copy = structuredClone(p)
  const ids = parseMotion('لوّح باليد اليسرى ثم امش واقفز ثم run and dance')
  expect(ids).toEqual(['wave-left', 'walk', 'jump', 'run', 'dance'])
  expect(parseMotion('open file')).toEqual([])
  const keys = sequence(p, ids)
  expect(keys[0].pose).toEqual(p)
  expect(keys.at(-1)!.pose).toEqual(p)
  expect(keys.every((k, i) => !i || k.time > keys[i - 1].time)).toBe(true)
  expect(sample(keys, 0.82)[15].y).toBeLessThan(p[15].y - 50)
  expect(sample(keys, 0.82)[16]).toEqual(p[16])
  expect(p).toEqual(copy)
})
test('interpolation, motion transfer and filtering preserve source limb lengths', () => {
  const rest = figure(),
    keys = preset(rest, 'wave')
  const other = keys[14].pose.map((p) => ({ ...p, x: p.x * 2, y: p.y * 2, z: p.z * 2 }))
  const pose = retarget(rest, other)
  expect(pose[16].y).toBeLessThan(rest[16].y - 80)
  expect(pose[16].x).toBeCloseTo(keys[14].pose[16].x, 5)
  expect(retarget(rest, other, 'lower')[16].y).toBeCloseTo(rest[16].y)
  const a = sample(keys, 1.123),
    b = stabilize(keys)[9].pose
  for (const i of [13, 14, 15, 16, 25, 26, 27, 28, 48, 70]) {
    for (const q of [a, b, pose]) expect(length(q, i)).toBeCloseTo(length(rest, i), 4)
  }
})
test('procedural poses remain finite, stabilize outliers and end at rest', () => {
  const rest = figure()
  for (const id of ['walk', 'run', 'dance', 'wave', 'bow', 'reach', 'jump', 'squat']) {
    const keys = preset(rest, id)
    expect(keys.every((k) => k.pose.every((p) => [p.x, p.y, p.z].every(Number.isFinite)))).toBe(true)
    expect(keys.at(-1)!.pose).toEqual(rest)
    expect(keys[12].pose).not.toEqual(rest)
  }
  const keys = preset(rest, 'jump')
  keys[8].pose[27].x += 450
  expect(Math.abs(stabilize(keys)[8].pose[27].x - rest[27].x)).toBeLessThan(80)
})
test('BVH exports rotations readable in Three and retargets a round trip', async () => {
  const rest = figure(),
    keys = preset(rest, 'wave')
  const file = await exportMotion(keys, 'bvh', 10)
  const text = new TextDecoder().decode(await data(file))
  const out = new BVHLoader().parse(text)
  expect(out.clip.duration).toBeCloseTo(2.4)
  expect(out.skeleton.bones.length).toBeGreaterThanOrEqual(89)
  const parsed = importBVH(text, rest)
  expect(parsed.length).toEqual(25)
  for (const i of [0, 5, 8, 14, 20, 23]) {
    const expected = sample(keys, parsed[i].time)
    for (const j of [11, 12, 13, 14, 15, 16, 25, 26, 27, 28]) {
      expect(parsed[i].pose[j].x).toBeCloseTo(expected[j].x, 3)
      expect(parsed[i].pose[j].y).toBeCloseTo(expected[j].y, 3)
    }
  }
  expect(() => importBVH(text.replace('Frames: 25', 'Frames: 900000'), rest)).toThrow('limit')
  expect(() => importBVH(text.slice(0, -90), rest)).toThrow('invalid')
  expect(() => importBVH('HIERARCHY ROOT xxx', rest)).toThrow('invalid')
})
test('GLB exports an animated skinned rig with embedded buffers', async () => {
  const blob = await exportMotion(preset(figure(), 'dance'), 'glb')
  const view = new DataView(await data(blob))
  expect(view.getUint32(0, true)).toBe(0x46546c67)
  expect(view.getUint32(8, true)).toBe(view.byteLength)
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(view.buffer, 20, view.getUint32(12, true))))
  expect(json.skins[0].joints).toHaveLength(89)
  expect(json.animations[0].channels).toHaveLength(89)
  expect(json.meshes[0].primitives[0].attributes.WEIGHTS_0).toBeDefined()
  const gltf = JSON.parse(
    new TextDecoder().decode(await data(await exportMotion(preset(figure(), 'dance'), 'gltf'))),
  )
  expect(gltf.buffers[0].uri).toMatch(/^data:/)
})
