import { expect, test } from 'vitest'
import * as T from 'three'
import { scaledStl } from '../app/meshExport'

test('binary STL is Z-up, seated, scaled in mm, and leaves the original intact', async () => {
  const shape = new T.BoxGeometry(1, 2, 3)
  shape.translate(2, 3, 1)
  const mesh = new T.Mesh(shape, new T.MeshStandardMaterial())
  const original = Array.from(shape.getAttribute('position').array)
  const out = new DataView(await scaledStl(mesh, 135))
  const triangles = out.getUint32(80, true)
  expect(triangles).toBe(12)
  expect(out.byteLength).toBe(84 + 50 * triangles)
  const box = new T.Box3()
  for (let index = 0; index < triangles; index++) {
    for (let j = 0; j < 3; j++) {
      const offset = 84 + index * 50 + 12 + j * 12
      box.expandByPoint(
        new T.Vector3(
          out.getFloat32(offset, true),
          out.getFloat32(offset + 4, true),
          out.getFloat32(offset + 8, true),
        ),
      )
    }
  }
  expect(box.min.z).toBeCloseTo(0, 4)
  expect(box.max.z).toBeCloseTo(135, 4)
  expect(box.max.x).toBeCloseTo(33.75)
  expect(box.max.y).toBeCloseTo(101.25)
  expect(Array.from(shape.getAttribute('position').array)).toEqual(original)
  await expect(scaledStl(mesh, 0)).rejects.toThrow('limit')
})
