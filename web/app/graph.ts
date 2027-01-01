import { type Step, ops } from './common'
export type GraphNode = { id: string; data: { step?: Step }; position: { x: number; y: number } }
export type GraphEdge = { source: string; target: string }
export function ordered(nodes: GraphNode[], edges: GraphEdge[], kind: string): Step[] {
  if (
    !Array.isArray(nodes) ||
    !Array.isArray(edges) ||
    nodes.length > 32 ||
    nodes.length < 3 ||
    edges.length !== nodes.length - 1
  )
    throw Error('chain')
  const seen = new Set<string>(),
    seq: Step[] = []
  const ids = new Set(nodes.map((x) => x.id))
  if (
    ids.size !== nodes.length ||
    !ids.has('in') ||
    !ids.has('out') ||
    edges.some((e) => e.target === 'in' || e.source === 'out')
  )
    throw Error('chain')
  let cur = 'in'
  while (cur !== 'out') {
    if (seen.has(cur)) throw Error('chain')
    seen.add(cur)
    const next = edges.filter((e) => e.source === cur)
    if (next.length !== 1) throw Error('chain')
    cur = next[0].target
    if (cur !== 'out') {
      const s = nodes.find((n) => n.id === cur)?.data.step,
        spec = s && ops[s.op]
      if (
        !s ||
        !spec?.kinds?.includes(kind[0]) ||
        !Number.isFinite(s.value) ||
        (spec.min != null && (s.value < spec.min || s.value > spec.max!))
      )
        throw Error('incompatible')
      seq.push(s)
    }
  }
  if (seen.size !== nodes.length - 1) throw Error('chain')
  return seq
}
