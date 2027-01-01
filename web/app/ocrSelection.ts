export type Rect = { x0: number; y0: number; x1: number; y1: number }
export type Word = {
  word: string
  confidence: number
  box: Rect
  line?: number
}
export type Reading = {
  text: string
  words: Word[]
  width: number
  height: number
  confidence: number
}
export type WordSelection = { anchor: number; end: number } | null
export type SelectionProps = {
  active: WordSelection
  select: (value: WordSelection) => void
}

export function span(active: WordSelection) {
  if (!active) return [-1, -1]
  return [Math.min(active.anchor, active.end), Math.max(active.anchor, active.end)]
}

export function selectedText(result: Reading, active: WordSelection) {
  const [lo, hi] = span(active)
  if (lo < 0 || !result.words[hi]) return ''
  return result.words
    .slice(lo, hi + 1)
    .map(({ word, line }, i, all) => {
      if (!i) return word
      const last = all[i - 1]
      const nextLine =
        line === undefined
          ? Math.abs(last.box.y0 - all[i].box.y0) > Math.max(2, last.box.y1 - last.box.y0) * 0.75
          : line !== last.line
      return (nextLine ? '\n' : ' ') + word
    })
    .join('')
}

export function relocate(result: Reading, region: Rect, width: number, height: number, pad: number): Reading {
  const w = region.x1 - region.x0 + 2 * pad,
    h = region.y1 - region.y0 + 2 * pad
  function at(v: number, length: number, dimension: number, min: number, max: number) {
    return Math.max(min, Math.min(max, min + (v * length) / dimension - pad))
  }
  return {
    ...result,
    width,
    height,
    words: result.words.map((item) => {
      const b = item.box
      return {
        ...item,
        box: {
          x0: at(b.x0, w, result.width, region.x0, region.x1),
          x1: at(b.x1, w, result.width, region.x0, region.x1),
          y0: at(b.y0, h, result.height, region.y0, region.y1),
          y1: at(b.y1, h, result.height, region.y0, region.y1),
        },
      }
    }),
  }
}

export function nearest(words: Word[], x: number, y: number, scaleX: number, scaleY: number, limit: number) {
  let at = -1,
    distance = limit * limit
  for (let i = 0; i < words.length; i++) {
    const { x0, y0, x1, y1 } = words[i].box
    const dx = Math.max(0, x0 - x, x - x1) / scaleX,
      dy = Math.max(0, y0 - y, y - y1) / scaleY
    const d = dx * dx + dy * dy
    if (d < distance) {
      at = i
      distance = d
    }
    if (!d) break
  }
  return at
}
