import { expect, it } from 'vitest'
import { cropped, layer, localPoint, resized, rotated, type Scene } from '../app/surface'
import { validateScene, validateSize } from '../app/photoEngine'
import { transform } from '../app/transform'

function design(): Scene {
  return { w: 800, h: 400, back: 'stone', color: '#ffffff', layers: [layer('ink', 800, 400, 'Sketch')] }
}
it('rotates the backdrop with the image and keeps the crop origin', () => {
  const d = rotated(cropped(design(), 100, 50, 300, 200), 1)
  expect([d.w, d.h]).toEqual([200, 300])
  expect(d.layers[0].x).toBe(50)
  expect(d.layers[0].y).toBe(300)
  expect(d.frame).toEqual({ rotation: 90, w: 800, h: 400, x: 50, y: 300 })
  const r = resized(d, 400, 300)
  expect(r.layers[0].h).toBe(800)
  expect(r.layers[0].w).toBe(800)
  expect(r.frame!.h).toBe(800)
})
it('maps screen-independent brush coordinates back to a turned and flipped image', () => {
  const d = design(),
    l = rotated(d, 1).layers[0]
  expect(localPoint(l, { x: 400, y: 0 })).toEqual({ x: 0, y: 0 })
  expect(localPoint({ ...l, flipX: true }, { x: 400, y: 0 })).toEqual({ x: 800, y: 0 })
  expect(localPoint({ ...l, flipY: true }, { x: 400, y: 0 })).toEqual({ x: 0, y: 400 })
})
it('bounds invalid canvas and layer data', () => {
  expect(() => validateSize(8193, 1)).toThrow('limit')
  expect(() => validateSize(4100, 4100)).toThrow('limit')
  expect(() => validateScene({ ...design(), layers: [] })).toThrow('invalid')
  expect(() => validateScene({ ...design(), back: 'outside' })).toThrow('invalid')
  expect(validateScene(design()).layers[0].kind).toBe('ink')
})
it('keeps the opposite corner of a rotated layer fixed when scaling', () => {
  const l = { ...design().layers[0], rotation: 90 }
  const next = transform(l, 'se', { x: 0, y: 0 }, { x: -100, y: 200 })
  expect(next.w).toBeCloseTo(1000)
  expect(next.h).toBeCloseTo(500)
  expect(next.x! + next.h! / 2).toBeCloseTo(l.x + l.h / 2)
  expect(next.y! - next.w! / 2).toBeCloseTo(l.y - l.w / 2)
})
it('stretches side handles from the centre and snaps rotation independently', () => {
  const l = design().layers[0]
  const start = { x: l.x + 50, y: l.y }
  const end = { x: start.x + 20, y: start.y + 24 }
  expect(transform(l, 'e', start, end, true, true)).toMatchObject({ w: 840, h: 400, x: l.x, y: l.y })
  expect(transform(l, 'rotate', start, end, true, false, true).rotation).toBe(15)
  expect(transform(l, 'nw', start, end, false)).toMatchObject({ w: 780, h: 376 })
})
