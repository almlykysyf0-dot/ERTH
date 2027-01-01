'use client'
import { useState, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { RefreshCw, Camera, MapPin } from 'lucide-react'
import { useLang, Any, saveBlob, err, api, showError, notify, refresh, Wait } from './common'
import { photoFov, studioLights } from './modelStage'
export default function Model({ url, ext, asset }: { url: string; ext: string; asset?: string }) {
  const el = useRef<HTMLDivElement>(null),
    ctrl = useRef<Any>({}),
    { t } = useLang()
  const [failure, fail] = useState(false),
    [ready, show] = useState(false),
    [light, brightness] = useState(4),
    [wire, lines] = useState(false),
    [spin, rotate] = useState(false),
    [bg, color] = useState('#181915'),
    [marks, mark] = useState<Any[]>([]),
    [label, caption] = useState('')
  useEffect(() => {
    const root = el.current!
    let disposed = false,
      renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    } catch {
      fail(true)
      return
    }
    const scene = new THREE.Scene(),
      camera = new THREE.PerspectiveCamera(39, 1, 0.01, 1000)
    root.appendChild(renderer.domElement)
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    renderer.setClearColor('#181915')
    renderer.outputColorSpace = THREE.SRGBColorSpace
    const controls = new OrbitControls(camera, renderer.domElement)
    camera.position.set(0, 0.7, 4.7)
    controls.enableDamping = true
    controls.saveState()
    controls.minDistance = 0.2
    controls.maxDistance = 20
    const key = new THREE.DirectionalLight(0xffe2b4, 4)
    key.position.set(4, 5, 2)
    const rim = new THREE.DirectionalLight(0xffbc64, 2)
    rim.position.set(-3, 2, -2)
    const sky = new THREE.HemisphereLight(0xfff7e3, 0x5b4b33, 1.65)
    scene.add(key, rim, sky)
    let fitted: THREE.Vector3 | undefined
    function fitPhoto() {
      if (!fitted) return
      const radius = Math.max(fitted.x / camera.aspect, fitted.y) / 2
      const d = fitted.z / 2 + radius / (0.85 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
      const previous = controls.position0.distanceTo(controls.target0)
      // Fit the first view and retain the inspected angle and zoom across resizes.
      controls.maxDistance = d * 3
      camera.position
        .sub(controls.target)
        .multiplyScalar(d / previous)
        .add(controls.target)
      controls.position0.set(0, 0, d)
      controls.update()
    }
    const resizer = new ResizeObserver(() => {
      if (!root.clientWidth || !root.clientHeight) return
      camera.aspect = root.clientWidth / root.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(root.clientWidth, root.clientHeight)
      fitPhoto()
    })
    resizer.observe(root)
    const material = new THREE.MeshStandardMaterial({
      color: 0xac6836,
      roughness: 0.58,
      metalness: 0.22,
      side: THREE.DoubleSide,
    })
    const holder = new THREE.Group()
    scene.add(holder)
    const manager = new THREE.LoadingManager()
    manager.setURLModifier((v) =>
      v === url || v.startsWith('data:') || v.startsWith('blob:') || v === new URL(url, location.href).href
        ? v
        : 'data:,',
    )
    function setup(object: THREE.Object3D) {
      if (disposed) return
      let photoModel = false
      object.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (ext !== 'gltf' && ext !== 'glb') obj.material = material
          if (!obj.geometry.attributes.normal) obj.geometry.computeVertexNormals()
          if (['fusion', 'hull', 'ai'].includes(obj.userData.mode)) {
            photoModel = true
            for (const m of [obj.material].flat()) if (m.map) m.map.anisotropy = 4
          }
        }
      })
      const box = new THREE.Box3().setFromObject(object),
        center = box.getCenter(new THREE.Vector3()),
        scale = 2.45 / Math.max(...box.getSize(new THREE.Vector3()).toArray())
      object.position.sub(center)
      holder.add(object)
      holder.scale.setScalar(scale)
      if (photoModel) {
        scene.remove(key, rim, sky)
        const relight = studioLights(scene)
        ctrl.current.relight = relight
        relight(0, 100)
        camera.fov = photoFov
        camera.updateProjectionMatrix()
        camera.position.set(0, 0, 1)
        controls.target.set(0, 0, 0)
        controls.saveState()
        fitted = box.getSize(new THREE.Vector3()).multiplyScalar(scale)
        fitPhoto()
      }
      show(true)
    }
    const error = () => fail(true)
    if (ext === 'obj') new OBJLoader(manager).load(url, setup, undefined, error)
    else if (ext === 'ply')
      new PLYLoader(manager).load(url, (g) => setup(new THREE.Mesh(g, material)), undefined, error)
    else new GLTFLoader(manager).load(url, (g) => setup(g.scene), undefined, error)
    function pin(m: Any) {
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.049, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xffed88 }),
      )
      sphere.position.fromArray(m.point)
      scene.add(sphere)
    }
    if (asset)
      api('records')
        .then((records: Any[]) => {
          if (disposed) return
          const a = records
            .filter((r) => r.kind === 'marker' && r.items.includes(asset) && Array.isArray(r.details.point))
            .map((r) => ({ ...r.details, name: r.name }))
          mark(a)
          a.forEach(pin)
        })
        .catch(showError)
    const ray = new THREE.Raycaster()
    ctrl.current = {
      renderer,
      key,
      controls,
      holder,
      locate: (x: number, y: number) => {
        ray.setFromCamera(new THREE.Vector2(x, y), camera)
        return ray.intersectObject(holder, true)[0]?.point.toArray()
      },
      pin,
    }
    let frame = 0
    function animate() {
      frame = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      resizer.disconnect()
      controls.dispose()
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
          for (const m of [obj.material].flat()) {
            m.map?.dispose()
            m.dispose()
          }
        }
      })
      renderer.dispose()
      renderer.domElement.remove()
      ctrl.current = {}
    }
  }, [url, ext, asset])
  useEffect(() => {
    const { renderer, key, controls, holder, relight } = ctrl.current
    if (!renderer) return
    renderer.setClearColor(bg)
    if (relight) relight(0, light * 25)
    else key.intensity = light
    controls.autoRotate = spin
    holder.traverse((o: any) => {
      if (o.isMesh) for (const m of [o.material].flat()) m.wireframe = wire
    })
  }, [bg, light, ready, wire, spin])
  async function place(e: React.MouseEvent<HTMLDivElement>) {
    if (!label.trim() || !asset) return
    const rect = e.currentTarget.getBoundingClientRect()
    const point = ctrl.current.locate(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
    )
    if (!point) return
    try {
      await api('records', 'POST', { kind: 'marker', name: label, details: { point }, items: [asset] })
      ctrl.current.pin({ point })
      mark([...marks, { name: label, point }])
      caption('')
      refresh()
    } catch (e) {
      showError(e)
    }
  }
  if (failure)
    return (
      <p>
        {t(
          'تعذّر تحميل المجسم. تحقق من دعم WebGL ومن أن جميع موارد الملف مضمّنة.',
          'Check WebGL support and embedded model resources.',
        )}
      </p>
    )
  return (
    <div className="modelview stack">
      <div
        ref={el}
        className="renderer"
        data-ready={ready}
        onDoubleClick={place}
        aria-label={t('اسحب للتدوير ومرّر للتقريب', 'Drag to rotate and scroll to zoom')}
      >
        {!ready && <Wait />}
      </div>
      <div className="row">
        <label>
          <input type="checkbox" checked={wire} onChange={(e) => lines(e.target.checked)} />
          {t('شبكة', 'Wireframe')}
        </label>
        <label>
          <input type="checkbox" checked={spin} onChange={(e) => rotate(e.target.checked)} />
          {t('تدوير', 'Orbit')}
        </label>
        <input
          type="color"
          aria-label={t('الخلفية', 'Background')}
          value={bg}
          onChange={(e) => color(e.target.value)}
        />
        <input
          aria-label={t('الإضاءة', 'Lighting')}
          type="range"
          min="0"
          max="12"
          value={light}
          onChange={(e) => brightness(+e.target.value)}
        />
        <button
          className="icon"
          title={t('استعادة الزاوية', 'Reset view')}
          onClick={() => ctrl.current.controls.reset()}
        >
          <RefreshCw />
        </button>
        <button
          className="icon"
          title={t('حفظ لقطة', 'Snapshot')}
          onClick={() => ctrl.current.renderer.domElement.toBlob((b: Blob) => b && saveBlob(b, 'ERTH.png'))}
        >
          <Camera />
        </button>
      </div>
      {asset && (
        <>
          <input
            type="text"
            maxLength={90}
            placeholder={t(
              'اكتب وصف النقطة ثم انقر مرتين على المجسم',
              'Label, then double-click on the surface',
            )}
            value={label}
            onChange={(e) => caption(e.target.value)}
          />
          <div className="row">
            {marks.map((m, i) => (
              <button
                key={i}
                className="textlink"
                onClick={() => ctrl.current.controls.target.fromArray(m.point)}
              >
                <MapPin />
                {m.name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
