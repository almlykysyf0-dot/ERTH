/** Orthographic calibration views of the same oval ceramic form at quarter turns.
 * Each horizontal cross-section is an ellipse. The motif is fixed on the surface.
 */
export async function sampleViews(): Promise<File[]> {
  const c = document.createElement('canvas')
  const size = (c.width = c.height = 600)
  const ctx = c.getContext('2d')!
  const shots: File[] = []
  const names = ['front', 'right', 'back', 'left']
  for (let view = 0; view < 4; view++) {
    const pixels = ctx.createImageData(size, size)
    for (let j = 0; j < 520; j++) {
      const h = j / 520
      const foot = 1 - 0.32 * Math.exp(-(((1 - h) * 20) ** 2))
      const belly = Math.exp(-Math.pow((h - 0.607) / 0.33, 2))
      const neck = 0.36 + 0.03 * Math.cos(h * 30) + 0.08 * Math.exp(-Math.pow((h - 0.028) * 40, 2))
      const radius = 205 * foot * (neck + (0.94 - neck) * belly)
      const width = radius * (view % 2 ? 0.65 : 1)
      for (let i = Math.ceil(-width); i <= width; i++) {
        const s = i / width,
          theta = Math.asin(s) + (view * Math.PI) / 2
        const idx = ((j + 40) * size + 300 + i) * 4
        const light = 0.44 + 0.56 * Math.sqrt(1 - s * s) - 0.16 * s + 0.17 * Math.exp(-((s + 0.48) ** 2) * 42)
        const gold = Math.abs(Math.cos(theta * 6 + 0.36)) * 0.078
        const trim =
          h < 0.035 ||
          Math.abs(h - 0.09) < 0.008 ||
          Math.abs(h - 0.34) < 0.015 ||
          Math.abs(h - 0.38) < 0.005 ||
          Math.abs(h - 0.795) < 0.019 ||
          h > 0.952
        const diamond = Math.abs(h - 0.58) * 0.58
        const motif = diamond < gold && diamond > gold * 0.57
        const blue = Math.abs(h - 0.58) < 0.016 && gold > 0.069
        const color = trim || motif ? [222, 175, 93] : blue ? [235, 229, 187] : [27, 107, 103]
        const factor = light * (0.91 + 0.09 * Math.cos(theta + 2.1)) * (0.94 + 0.06 * Math.sin(h * Math.PI))
        pixels.data.set([...color.map((v) => v * factor), 255], idx)
      }
    }
    ctx.putImageData(pixels, 0, 0)
    const blob = await new Promise<Blob>((ok, fail) => c.toBlob((v) => (v ? ok(v) : fail(Error('invalid')))))
    shots.push(new File([blob], 'erth-' + (view + 1) + '-' + names[view] + '.png', { type: 'image/png' }))
  }
  return shots
}
