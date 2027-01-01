'use client'
import { useEffect, useRef, useState } from 'react'
import {
  Mic,
  Camera,
  UploadCloud,
  LockKeyhole,
  FolderOpen,
  Square,
  Play,
  ArrowUpFromLine,
  Plus,
  CircleStop,
  Files,
} from 'lucide-react'
import {
  Kind,
  Any,
  err,
  useStore,
  useLang,
  sample,
  go,
  get,
  modal,
  api,
  refresh,
  ensure,
  notify,
  showError,
  bytes,
  Arrow,
  labels,
  Jump,
  Wait,
} from './common'
const accept = {
  image: '.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.png',
  document: '.pdf,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.png',
  audio: '.mp3,.wav,.m4a,.flac,.ogg,.aac,.opus,.weba,.webm',
  video: '.mp4,.mkv,.webm,.avi,.mov',
  model: '.glb,.gltf,.ply,.obj',
}
export default function Uploader({ kind, done }: { kind?: Kind; done?: () => void }) {
  const { t } = useLang(),
    { home, me } = useStore()
  const [drag, hover] = useState(false),
    [busy, wait] = useState(''),
    [progress, update] = useState(0),
    [record, onAir] = useState(false),
    [issue, fail] = useState('')
  const [autoOld, applyOld] = useState(false)
  const input = useRef<HTMLInputElement>(null),
    camera = useRef<HTMLInputElement>(null),
    mic = useRef<MediaRecorder | null>(null),
    xhr = useRef<XMLHttpRequest | null>(null)
  useEffect(
    () => () => {
      if (mic.current) {
        mic.current.onstop = null
        mic.current.stream.getTracks().forEach((t) => t.stop())
      }
    },
    [],
  )
  function upload(file: File): Promise<Any> {
    return new Promise((resolve, reject) => {
      const req = (xhr.current = new XMLHttpRequest())
      req.open('POST', '/api/upload?hint=' + (kind || ''))
      req.setRequestHeader('X-ERTH', '1')
      req.upload.onprogress = (e) => {
        if (e.lengthComputable) update(Math.round((100 * e.loaded) / e.total))
      }
      req.onload = () => {
        try {
          const data = JSON.parse(req.responseText)
          if (req.status >= 400) reject(Error(data.detail))
          else resolve(data)
        } catch {
          reject(Error('invalid'))
        }
      }
      req.onerror = () => reject(Error('offline'))
      req.onabort = () => reject(Error('cancelled'))
      const form = new FormData()
      form.append('file', file)
      req.send(form)
    })
  }
  async function add(files: FileList | File[] | null) {
    if (busy || !files?.length) return
    const all = Array.from(files)
    let first = ''
    fail('')
    try {
      wait(t('فتح الأرشيف', 'Opening archive'))
      await ensure()
      for (const f of all) {
        if (home.services.max && f.size > home.services.max) throw Error('limit')
        update(0)
        wait(f.name)
        const a = await upload(f)
        if (!first)
          first =
            kind === 'document' && a.ext !== 'pdf'
              ? 'editor/' + a.id + '/document'
              : a.kind === 'image'
                ? 'editor/' + a.id + (kind === 'image' && autoOld ? '/old' : '/restore')
                : 'studio/' + a.id
        if (a.duplicate)
          notify(
            t('الملف موجود، فتحنا النسخة المحفوظة.', 'This file already exists. Opening the saved copy.'),
          )
      }
      done?.()
      go(all.length === 1 ? first : 'archive')
    } catch (e: any) {
      fail(e.message)
      showError(e)
    } finally {
      if (input.current) input.current.value = ''
      if (camera.current) camera.current.value = ''
      wait('')
      refresh()
    }
  }
  async function capture() {
    if (record) {
      mic.current?.stop()
      return
    }
    if (
      !confirm(
        t(
          'تأكد من موافقة جميع المشاركين قبل بدء التسجيل وحفظه في الأرشيف.',
          'Confirm everyone agrees to recording and saving this interview.',
        ),
      )
    )
      return
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = (mic.current = new MediaRecorder(stream))
      const parts: Blob[] = []
      recorder.ondataavailable = (e) => parts.push(e.data)
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((t) => t.stop())
        onAir(false)
        add([
          new File(parts, 'ERTH-' + Date.now() + (recorder.mimeType.includes('mp4') ? '.m4a' : '.webm'), {
            type: recorder.mimeType,
          }),
        ])
      }
      recorder.start()
      onAir(true)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      fail('denied')
    }
  }
  return (
    <div className="stack">
      <input
        hidden
        ref={input}
        type="file"
        multiple
        accept={kind ? accept[kind] : Object.values(accept).join(',')}
        onChange={(e) => add(e.target.files)}
      />
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => add(e.target.files)}
      />
      <div
        className={'drop ' + (drag ? 'over' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          hover(true)
        }}
        onDragLeave={() => hover(false)}
        onDrop={(e) => {
          e.preventDefault()
          hover(false)
          add(e.dataTransfer.files)
        }}
      >
        {busy ? (
          <>
            <Wait label={busy} />
            <progress max="100" value={progress} />
            <small>
              {progress === 100 ? t('فحص المحتوى وحفظه…', 'Checking and saving…') : progress + '%'}
            </small>
            {progress < 100 && (
              <button className="btn" onClick={() => xhr.current?.abort()}>
                {t('إلغاء', 'Cancel')}
              </button>
            )}
          </>
        ) : (
          <>
            <UploadCloud />
            <h3>{t('اسحب ملفاتك إلى هنا', 'Drop files here')}</h3>
            <small dir="ltr">
              {kind
                ? accept[kind].replaceAll(',', ' · ').replaceAll('.', '').toUpperCase()
                : 'JPG · PNG · PDF · WAV · MP4 · GLB …'}
            </small>
            {kind === 'image' && (
              <label className="row">
                <input
                  type="checkbox"
                  data-testid="restore-on-upload"
                  checked={autoOld}
                  onChange={(e) => applyOld(e.target.checked)}
                />
                {t('ترميم الصور القديمة عند الفتح', 'Restore old photos on open')}
              </label>
            )}
            {kind === 'document' && (
              <small>
                {t(
                  'تُفتح صور الوثائق مع تحسين قابل للتعديل. تُفتح ملفات PDF في مختبر الوثائق.',
                  'Document photos open with editable enhancements. PDFs open in the document lab.',
                )}
              </small>
            )}
            <div className="row">
              <button className="btn primary" disabled={record} onClick={() => input.current?.click()}>
                <FolderOpen />
                {t('اختيار الملفات', 'Choose files')}
              </button>
              {(kind === 'image' || kind === 'document') && (
                <button className="btn" onClick={() => camera.current?.click()}>
                  <Camera />
                  {t('تصوير', 'Camera')}
                </button>
              )}
              {kind === 'audio' && (
                <button className={'btn ' + (record ? 'danger' : '')} onClick={capture}>
                  {record ? <CircleStop /> : <Mic />}
                  {record ? t('إيقاف وحفظ', 'Stop and save') : t('تسجيل', 'Record')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
      {issue && (
        <p role="alert" className="bad">
          {err(issue)}
        </p>
      )}
      <small>
        <LockKeyhole /> {t('خاص افتراضيًا. حد الملف', 'Private by default. File limit')}{' '}
        {bytes(home.services.max || 0)}.
      </small>
      {kind && (
        <div className="row spread">
          <button
            className="textlink"
            disabled={!!busy || record}
            onClick={async () => {
              wait(t('إعداد العيّنة', 'Preparing sample'))
              await sample(kind === 'image' ? 'damaged' : kind)
              wait('')
            }}
          >
            <Play />
            {t('جرّب عيّنة تعليمية', 'Try a teaching sample')}
          </button>
          <a className="textlink" href="#archive">
            {t('من أرشيفي', 'From my archive')}
            <Arrow />
          </a>
        </div>
      )}
    </div>
  )
}
