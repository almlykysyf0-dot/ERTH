import { Mesh, Vector3 } from 'three'
import type { SculptMesh } from './modelStage'

/** A geometry-only, Z-up binary STL. Scale belongs to this export, not the source scene. */
export async function scaledStl(model: SculptMesh, heightMm: number) {
  if (!Number.isFinite(heightMm) || heightMm < 1 || heightMm > 5000) throw Error('limit')
  const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
  const geometry = model.geometry
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  const center = box.getCenter(new Vector3())
  const extent = box.max.y - box.min.y
  if (!(extent > 1e-8) || !Number.isFinite(extent)) throw Error('invalid')
  const scale = heightMm / extent
  const copy = new Mesh(geometry, model.material)
  copy.rotation.x = Math.PI / 2
  copy.scale.setScalar(scale)
  copy.position.set(-center.x * scale, center.z * scale, -box.min.y * scale)
  copy.updateMatrixWorld(true)
  return new STLExporter().parse(copy, { binary: true }).buffer
}
