'use client'
import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  ReactFlowProvider,
  useReactFlow,
  Node,
  Edge,
  Connection,
  Position,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Play, Save, Plus, Trash2, Upload, Download, RotateCcw, Layers, ChevronDown } from 'lucide-react'
import {
  Any,
  Step,
  kinds,
  Kind,
  nouns,
  Wait,
  Media,
  Jump,
  Title,
  Dialog,
  api,
  ops,
  opName,
  step,
  err,
  go,
  useLang,
  useData,
  useStore,
  notify,
  refresh,
  showError,
  exportText,
} from './common'
import { Params, available, JobList, useProcess } from './processing'
import { ordered } from './graph'
type N = Node<{ step?: Step; label?: string }>
const box = (id: string, x: number, y: number, op?: string): N => ({
  id,
  position: { x, y },
  type: id === 'in' ? 'input' : id === 'out' ? 'output' : 'default',
  data: op ? { step: step(op) } : {},
  deletable: !!op,
})
const edge = (a: string, b: string): Edge => ({ id: a + '-' + b, source: a, target: b })
const init = (kind: Kind) => [
  box('in', 140, 0),
  box(
    'a',
    140,
    100,
    kind === 'image' ? 'restore' : kind === 'document' ? 'shadows' : kind === 'model' ? 'mesh' : 'denoise',
  ),
  box('b', 140, 200, 'analyze'),
  box('out', 140, 300),
]
const links = () => [edge('in', 'a'), edge('a', 'b'), edge('b', 'out')]
function Board({ assets, records }: { assets: Media[]; records: Any[] }) {
  const { t, en } = useLang(),
    { id, extra, home } = useStore()
  const input = useRef<HTMLInputElement>(null),
    [fileIds, choose] = useState<string[]>(() =>
      id === 'batch'
        ? JSON.parse(sessionStorage.workflowitems || '[]')
        : assets.some((a) => a.id === id)
          ? [id]
          : assets.slice(0, 1).map((a) => a.id),
    )
  const chosen = assets.filter((a) => fileIds.includes(a.id))
  const [kind, change] = useState<Kind>(chosen[0]?.kind || 'image')
  const [nodes, setNodes, onNodesChange] = useNodesState<N>(init(kind)),
    [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(links())
  const [current, select] = useState('a'),
    [save, show] = useState(false)
  const flow = useReactFlow(),
    { run, busy, jobs } = useProcess(),
    templates = records.filter((r) => r.kind === 'workflow')
  const selected = nodes.find((n) => n.id === current)?.data?.step
  function fit() {
    setTimeout(() => flow.fitView({ padding: 0.25, duration: 220 }), 60)
  }
  function reset(k: Kind) {
    setNodes(init(k))
    setEdges(links())
    change(k)
    select('a')
    fit()
  }
  function add(op: string, position?: { x: number; y: number }) {
    const nid = crypto.randomUUID(),
      out = nodes.find((n) => n.id === 'out')!,
      last = edges.find((e) => e.target === 'out')
    if (nodes.length >= 32) return
    setNodes((old) => [
      ...old.map((n) =>
        n.id === 'out' ? { ...n, position: { ...n.position, y: out.position.y + 105 } } : n,
      ),
      box(nid, position?.x ?? out.position.x, position?.y ?? out.position.y, op),
    ])
    if (last)
      setEdges((old) => [...old.filter((e) => e.id !== last.id), edge(last.source, nid), edge(nid, 'out')])
    select(nid)
    fit()
  }
  function remove() {
    const prev = edges.find((e) => e.target === current),
      next = edges.find((e) => e.source === current)
    setNodes(nodes.filter((n) => n.id !== current))
    setEdges([
      ...edges.filter((e) => e.target !== current && e.source !== current),
      ...(prev && next ? [edge(prev.source, next.target)] : []),
    ])
    select('')
  }
  const msg = t(
    'اربط كل العقد بمسار واحد من المدخل إلى التصدير، دون دورات أو تفرعات.',
    'Connect every node in one input-to-export chain without cycles or branches.',
  )
  function valid() {
    try {
      return ordered(nodes, edges, kind)
    } catch (e: any) {
      notify(e.message === 'chain' ? msg : err(e.message), true)
      return null
    }
  }
  function serialize() {
    return {
      kind,
      nodes: nodes.map((n) => ({ id: n.id, position: n.position, step: n.data.step })),
      edges: edges.map(({ source, target }) => ({ source, target })),
    }
  }
  function restore(d: Any) {
    try {
      if (
        !kinds.includes(d.kind) ||
        !Array.isArray(d.nodes) ||
        d.nodes.length > 32 ||
        !Array.isArray(d.edges)
      )
        throw Error()
      const ns = d.nodes.map((n: Any) => {
        if (typeof n.id !== 'string' || !Number.isFinite(n.position.x) || !Number.isFinite(n.position.y))
          throw Error()
        return { ...box(n.id, n.position.x, n.position.y), data: { step: n.step }, deletable: !!n.step }
      })
      const es = d.edges.map((e: Any) => edge(e.source, e.target))
      ordered(ns, es, d.kind)
      setNodes(ns)
      setEdges(es)
      select('')
      change(d.kind)
      choose(fileIds.filter((k) => assets.find((a) => a.id === k)?.kind === d.kind))
      fit()
    } catch {
      notify(msg, true)
    }
  }
  useEffect(() => {
    if (id === 'template' && extra) {
      const target = templates.find((p) => p.id === extra)
      if (target) restore(target.details)
    }
  }, [id, extra])
  function execute() {
    const steps = valid()
    if (!steps) return
    if (!chosen.length || chosen.length > 20 || chosen.some((a) => a.kind !== kind)) {
      notify(t('اختر من ملف واحد إلى ٢٠ ملفًا من نفس النوع.', 'Select 1–20 files of the same type.'), true)
      return
    }
    run(chosen, steps)
  }
  const visual = nodes.map((n) => ({
    ...n,
    className: n.id === current ? 'focus-node' : '',
    data: {
      ...n.data,
      label:
        n.id === 'in'
          ? t('المادة الأصلية', 'Original')
          : n.id === 'out'
            ? t('التصدير', 'Export')
            : opName(n.data.step!.op, t),
    },
  }))
  return (
    <>
      <Title
        title={t('مسار الترميم', 'Restoration workflow')}
        sub={t(
          'اسحب أداة إلى اللوحة. لتغيير الترتيب احذف الوصلة ثم اسحب بين النقطتين.',
          'Drag a tool onto the board. Delete an edge and drag between handles to reconnect.',
        )}
      >
        <button
          className="btn"
          onClick={() => {
            if (valid()) show(true)
          }}
        >
          <Save />
          {t('حفظ قالب', 'Save template')}
        </button>
        <button className="btn primary" disabled={busy} onClick={execute}>
          <Play />
          {t('تنفيذ المسار', 'Run workflow')}
        </button>
      </Title>
      <div className="row chips">
        <select
          value={kind}
          aria-label={t('النوع', 'Type')}
          onChange={(e) => {
            choose([])
            reset(e.target.value as Kind)
          }}
        >
          {kinds.map((k) => (
            <option value={k} key={k}>
              {nouns(t)[k]}
            </option>
          ))}
        </select>
        <select
          value=""
          aria-label={t('قالب', 'Template')}
          onChange={(e) => {
            const r = templates.find((x) => x.id === e.target.value)
            if (r) restore(r.details)
          }}
        >
          <option value="">{t('قوالبي', 'My templates')}</option>
          {templates.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button className="btn small" onClick={() => reset(kind)}>
          <RotateCcw />
          {t('ضبط', 'Reset')}
        </button>
        <button
          className="btn small"
          onClick={() => {
            if (valid()) exportText(JSON.stringify(serialize(), null, 2), 'ERTH-workflow.json')
          }}
        >
          <Download /> JSON
        </button>
        <button className="btn small" onClick={() => input.current?.click()}>
          <Upload />
          {t('استيراد', 'Import')}
        </button>
        <input
          type="file"
          accept=".json"
          hidden
          ref={input}
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              if (f.size > 80000) throw Error()
              restore(JSON.parse(await f.text()))
            } catch {
              notify(msg, true)
            }
          }}
        />
      </div>
      <div className="editor flow">
        <section className="panel toolpane">
          <h3>{t('العقد', 'Nodes')}</h3>
          <div className="tool-list">
            {Object.keys(ops)
              .filter((op) => ops[op].kinds.includes(kind[0]) && available(op, home.services))
              .map((op) => (
                <button
                  key={op}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('erth', op)}
                  onClick={() => add(op)}
                >
                  {opName(op, t)}
                  <Plus />
                </button>
              ))}
          </div>
        </section>
        <div
          className="canvas"
          dir="ltr"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const op = e.dataTransfer.getData('erth')
            if (ops[op]?.kinds.includes(kind[0]))
              add(op, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }))
          }}
        >
          <ReactFlow
            nodes={visual}
            edges={edges.map((e) => ({ ...e, animated: busy }))}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={(link) => setEdges((es) => addEdge(link, es))}
            onNodeClick={(_, n) => select(n.id)}
            fitView
            deleteKeyCode={['Delete', 'Backspace']}
          >
            <Background gap={24} />
            <MiniMap zoomable pannable />
            <Controls />
          </ReactFlow>
        </div>
        <section className="panel stack controls">
          {selected && (
            <>
              <div className="row spread">
                <h3>{opName(selected.op, t)}</h3>
                <button className="icon" title={t('حذف', 'Delete')} onClick={remove}>
                  <Trash2 />
                </button>
              </div>
              <Params
                s={selected}
                change={(s) =>
                  setNodes(nodes.map((n) => (n.id === current ? { ...n, data: { step: s } } : n)))
                }
              />
            </>
          )}
          <h4>
            {t('ملفات الإدخال', 'Input media')} ({chosen.length})
          </h4>
          <div className="chooser">
            {assets
              .filter((a) => a.kind === kind)
              .map((a) => (
                <label key={a.id}>
                  <input
                    type="checkbox"
                    checked={fileIds.includes(a.id)}
                    onChange={(e) =>
                      choose(e.target.checked ? [...fileIds, a.id] : fileIds.filter((k) => k !== a.id))
                    }
                  />
                  {a.name}
                </label>
              ))}
          </div>
          <Jump to={'lab/' + kind}>{t('رفع ملف', 'Upload')}</Jump>
          <JobList jobs={jobs} />
        </section>
      </div>
      {save && (
        <Dialog title={t('حفظ القالب', 'Save template')} onClose={() => show(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              try {
                await api('records', 'POST', {
                  name: new FormData(e.currentTarget).get('name'),
                  kind: 'workflow',
                  details: { ...serialize(), steps: valid() },
                })
                show(false)
                refresh()
                notify(t('حُفظ القالب', 'Template saved'))
              } catch (e) {
                showError(e)
              }
            }}
          >
            <input
              type="text"
              required
              name="name"
              placeholder={t('اسم القالب', 'Template name')}
              maxLength={120}
            />
            <button className="btn primary">{t('حفظ', 'Save')}</button>
          </form>
        </Dialog>
      )}
    </>
  )
}
export default function Workflow() {
  const a = useData('library?limit=500'),
    r = useData('records')
  return a.data && r.data ? (
    <ReactFlowProvider>
      <Board assets={a.data.items} records={r.data} />
    </ReactFlowProvider>
  ) : (
    <Wait error={a.error || r.error} />
  )
}
