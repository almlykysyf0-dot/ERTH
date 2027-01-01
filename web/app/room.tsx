'use client'
import { useRef, useEffect, useState } from 'react'
import * as THREE from 'three'
import { useLang, Any, go, Arrow } from './common'
import { ChevronRight, ChevronLeft } from 'lucide-react'
export default function Room({ items }: { items: Any[] }) {
  const { t, en } = useLang()
  const host = useRef<HTMLDivElement>(null),
    [index, focus] = useState(0),
    [failed, fail] = useState(false),
    target = useRef(0)
  useEffect(() => {
    const parent = host.current!
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch {
      fail(true)
      return
    }
    const scene = new THREE.Scene(),
      camera = new THREE.PerspectiveCamera(56, 1, 0.1, 50)
    parent.appendChild(renderer.domElement)
    renderer.setPixelRatio(Math.min(1.8, devicePixelRatio))
    camera.position.set(0, 1.75, 0)
    const stone = new THREE.MeshStandardMaterial({ color: 0x27322d, roughness: 0.8, side: THREE.BackSide })
    const walls = new THREE.Mesh(new THREE.CylinderGeometry(5.45, 5.45, 5, 64), stone)
    walls.position.y = 2.5
    scene.add(walls)
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(5.6, 64),
      new THREE.MeshStandardMaterial({ color: 0x543a27, roughness: 0.68 }),
    )
    floor.rotation.x = -Math.PI / 2
    scene.add(floor)
    const gold = new THREE.MeshStandardMaterial({ color: 0xc2a163, metalness: 0.5, roughness: 0.45 }),
      loader = new THREE.TextureLoader()
    const clickable: THREE.Mesh[] = []
    items.forEach((x, i) => {
      const group = new THREE.Group(),
        angle = (Math.PI * 2 * i) / items.length
      group.rotation.y = angle
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.38, 2.5, 0.12), gold)
      frame.position.set(0, 1.8, -4.15)
      group.add(frame)
      const border = new THREE.Mesh(
        new THREE.BoxGeometry(3.29, 2.41, 0.14),
        new THREE.MeshStandardMaterial({ color: 0x171712 }),
      )
      border.position.set(0, 1.8, -4.13)
      group.add(border)
      loader.load(x.src, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace
        const ar = tex.image.width / tex.image.height
        const obj = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.min(3.1, 2.22 * ar), Math.min(2.22, 3.1 / ar)),
          new THREE.MeshBasicMaterial({ map: tex }),
        )
        obj.position.set(0, 1.8, -4.03)
        obj.userData.key = x.id
        group.add(obj)
        clickable.push(obj)
      })
      const spot = new THREE.SpotLight(0xffd59c, 36, 6, 0.83, 0.68)
      spot.position.set(0, 4, -2.4)
      spot.target = frame
      group.add(spot)
      scene.add(group)
    })
    scene.add(new THREE.HemisphereLight(0xfaf4da, 0x90754a, 1.1))
    const ro = new ResizeObserver(() => {
      renderer.setSize(parent.clientWidth, parent.clientHeight)
      camera.aspect = parent.clientWidth / parent.clientHeight
      camera.fov = camera.aspect < 1 ? 82 : 56
      camera.updateProjectionMatrix()
    })
    ro.observe(parent)
    const ray = new THREE.Raycaster()
    function click(e: MouseEvent) {
      const r = parent.getBoundingClientRect()
      ray.setFromCamera(
        new THREE.Vector2((2 * (e.clientX - r.left)) / r.width - 1, 1 - (2 * (e.clientY - r.top)) / r.height),
        camera,
      )
      const hit = ray.intersectObjects(clickable)[0]
      if (hit) go('museum/' + hit.object.userData.key)
    }
    parent.addEventListener('click', click)
    let timer = 0
    const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches
    function animate() {
      timer = requestAnimationFrame(animate)
      camera.rotation.y += (target.current - camera.rotation.y) * (reduced ? 1 : 0.07)
      renderer.render(scene, camera)
    }
    animate()
    return () => {
      cancelAnimationFrame(timer)
      parent.removeEventListener('click', click)
      ro.disconnect()
      renderer.domElement.remove()
      renderer.dispose()
      scene.traverse((x: any) => {
        x.geometry?.dispose()
        x.material?.map?.dispose()
        x.material?.dispose()
      })
    }
  }, [items])
  function move(n: number) {
    target.current += (n * Math.PI * 2) / items.length
    focus((index + n + items.length) % items.length)
  }
  if (!items.length) return null
  return (
    <div className="panel stack">
      {failed ? (
        <p>{t('الجولة تحتاج WebGL. استخدم المعرض العادي.', 'WebGL unavailable. Use gallery view.')}</p>
      ) : (
        <div className="room" ref={host} />
      )}
      <div className="row spread">
        <button className="icon" title={t('السابق', 'Previous')} onClick={() => move(-1)}>
          <ChevronRight />
        </button>
        <a className="textlink" href={'#museum/' + items[index].id}>
          {en ? items[index].en : items[index].ar}
          <Arrow />
        </a>
        <button className="icon" title={t('التالي', 'Next')} onClick={() => move(1)}>
          <ChevronLeft />
        </button>
      </div>
    </div>
  )
}
