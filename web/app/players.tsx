'use client'
import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import WaveSurfer from 'wavesurfer.js'
import { useLang, useStore, Any, Wait, Media, file, api, notify, showError, refresh } from './common'
import { BookmarkPlus, Play, Pause, Download, Expand, RefreshCcw } from 'lucide-react'
const Model = lazy(() => import('./model'))
export function Wave({ url, asset }: { url: string; asset?: string }) {
  const { t } = useLang()
  const box = useRef<HTMLDivElement>(null),
    ws = useRef<WaveSurfer | null>(null)
  const [play, state] = useState(false),
    [time, seek] = useState(0),
    [fail, failed] = useState(false),
    [dur, length] = useState(0)
  useEffect(() => {
    let done = false
    const w = (ws.current = WaveSurfer.create({
      container: box.current!,
      waveColor: '#977b48',
      progressColor: '#efc77b',
      cursorColor: '#d7b266',
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
      height: 140,
      normalize: true,
    }))
    w.on('play', () => state(true))
    w.on('pause', () => state(false))
    w.on('timeupdate', (n) => seek(n))
    w.on('ready', (n) => length(n))
    w.on('error', () => {
      if (!done) failed(true)
    })
    w.load(url).catch(() => {
      if (!done) failed(true)
    })
    return () => {
      done = true
      w.destroy()
    }
  }, [url])
  return (
    <div className="wave stack" dir="ltr">
      <div ref={box} />
      {fail ? (
        <audio controls src={url} />
      ) : (
        <div className="row spread">
          <button
            aria-label={t('تشغيل أو إيقاف', 'Play or pause')}
            className="btn primary"
            onClick={() => ws.current?.playPause().catch(showError)}
          >
            {play ? <Pause /> : <Play />}
          </button>
          <span>
            {time.toFixed(1)} / {dur.toFixed(1)} s
          </span>
          <select
            aria-label={t('سرعة التشغيل', 'Playback speed')}
            onChange={(e) => ws.current?.setPlaybackRate(+e.target.value)}
            defaultValue="1"
          >
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
              <option value={n} key={n}>
                {n}×
              </option>
            ))}
          </select>
          {asset && (
            <button
              className="icon"
              title={t('علامة زمنية', 'Add marker')}
              onClick={async () => {
                const name = prompt(t('عنوان المقطع', 'Marker name'))
                if (!name) return
                try {
                  await api('records', 'POST', { kind: 'marker', name, details: { time }, items: [asset] })
                  refresh()
                  notify(t('حُفظت العلامة', 'Marker saved'))
                } catch (e) {
                  showError(e)
                }
              }}
            >
              <BookmarkPlus />
            </button>
          )}
        </div>
      )}
      {asset && <Markers id={asset} jump={(n) => ws.current?.setTime(n)} />}
    </div>
  )
}
function Markers({ id, jump }: { id: string; jump: (s: number) => void }) {
  const [items, set] = useState<Any[]>([])
  const [key, reload] = useState(0)
  const tick = useStore((s) => s.tick)
  useEffect(() => {
    api('records')
      .then((rows: Any[]) =>
        set(rows.filter((a) => a.kind === 'marker' && a.items.includes(id) && a.details.time != null)),
      )
      .catch(showError)
  }, [id, key, tick])
  return (
    <div className="row">
      {items.map((m) => (
        <div className="row" key={m.id}>
          <button className="textlink" onClick={() => jump(m.details.time)}>
            {m.details.time.toFixed(1)}s · {m.name}
          </button>
          <button
            onClick={() =>
              api('records/' + m.id, 'DELETE')
                .then(() => reload(key + 1))
                .catch(showError)
            }
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
export function Player({
  url,
  kind,
  ext,
  asset,
  subtitles,
}: {
  url: string
  kind: string
  ext: string
  asset?: string
  subtitles?: string
}) {
  const { t } = useLang()
  if (ext === 'tiff' || ext === 'tif')
    return (
      <a className="btn" href={url} download>
        <Download /> TIFF
      </a>
    )
  if (ext === 'pdf')
    return (
      <a className="btn" href={url} target="_blank" rel="noopener">
        <Download />
        {t('فتح المستند', 'Open PDF')}
      </a>
    )
  if (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext))
    return <img src={url} alt={t('معاينة', 'Preview')} />
  if (['wav', 'mp3', 'flac', 'ogg'].includes(ext) || kind === 'audio')
    return <Wave key={url} url={url} asset={asset} />
  if (kind === 'video')
    return (
      <video controls playsInline src={url}>
        {subtitles && <track kind="captions" default src={subtitles} />}
      </video>
    )
  if (kind === 'model')
    return (
      <Suspense fallback={<Wait />}>
        <Model key={url} url={url} ext={ext} asset={asset} />
      </Suspense>
    )
  return <img src={url} alt={t('معاينة', 'Preview')} />
}
export function Meter({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1)
  return (
    <div className="meter" dir="ltr">
      {values.map((n, i) => (
        <i
          key={i}
          style={{ height: (n / max) * 100 + '%', background: color }}
          title={i * 4 + '–' + (i * 4 + 3) + ' · ' + n}
        />
      ))}
    </div>
  )
}
function Gram({ data }: { data: number[][] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    data.forEach((freq, i) =>
      freq.forEach((db, j) => {
        ctx.fillStyle = 'hsl(' + (170 - db / 2) + ' 70% ' + (9 + db * 0.26) + '%)'
        ctx.fillRect(i, 63 - j, 1, 1)
      }),
    )
  }, [data])
  return <canvas className="gram" width={data.length} height={64} ref={canvas} />
}
export function Facts({ info }: { info: Any }) {
  const { t } = useLang()
  const labels: Record<string, string> = {
    width: t('العرض', 'Width'),
    height: t('الارتفاع', 'Height'),
    pages: t('الصفحات', 'Pages'),
    mode: t('النمط', 'Mode'),
    brightness: t('الإضاءة', 'Brightness'),
    contrast: t('التباين', 'Contrast'),
    focus: t('تباين لابلاس', 'Laplacian variance'),
    noise: t('فرق الوسيط', 'Median residual'),
    duration: t('المدة بالثواني', 'Seconds'),
    bitrate: t('بت لكل ثانية', 'Bitrate'),
    rate: t('معدل العينات', 'Sample rate'),
    audio: t('ترميز الصوت', 'Audio codec'),
    video: t('ترميز الفيديو', 'Video codec'),
    fps: 'FPS',
    channels: t('القنوات', 'Channels'),
    vertices: t('الرؤوس', 'Vertices'),
    faces: t('الأوجه', 'Faces'),
    mse: 'MSE',
    psnr: 'PSNR (dB)',
    ssim: 'SSIM',
    ms: t('الوقت بالمللي ثانية', 'Time in ms'),
    confidence: t('ثقة القراءة ٪', 'OCR confidence %'),
    area: t('المساحة', 'Area'),
  }
  return (
    <div className="facts">
      {Object.entries(labels)
        .filter(([k]) => info[k] != null)
        .map(([k, l]) => (
          <div key={k}>
            <small>{l}</small>
            <strong dir="ltr">{String(info[k])}</strong>
          </div>
        ))}
    </div>
  )
}
export function Analysis({ info }: { info: Any }) {
  const { t } = useLang()
  return (
    <div className="stack">
      <Facts info={info} />
      {info.hist && (
        <>
          <h4>{t('توزيع شدّة القنوات', 'RGB histograms')}</h4>
          {info.hist.map((v: number[], i: number) => (
            <Meter key={i} values={v} color={['#ca6855', '#60ae8e', '#619adb'][i]} />
          ))}
          <small>
            {t(
              'تقيس مؤشرات التشابه الفرق عن المدخل عند تطابق الأبعاد. لا تثبت دقة الاستعادة التاريخية.',
              'Similarity measures compare with the same-size input. They cannot establish historical accuracy.',
            )}
          </small>
        </>
      )}
      {info.fft && (
        <>
          <h4>{t('طيف الترددات حتى ٨ كيلوهرتز', 'Spectrum up to 8 kHz')}</h4>
          <Meter values={info.fft} color="var(--accent)" />
          <Gram data={info.gram} />
          <small>
            {t('الطيف الزمني لأول', 'Spectrogram of the first')} {info.sample_seconds}{' '}
            {t('ثانية بعد إعادة أخذ العينات.', 'seconds, resampled.')}
          </small>
        </>
      )}
      {info.words?.length > 0 && (
        <details>
          <summary>{t('كلمات منخفضة الثقة', 'Low confidence words')}</summary>
          <p>
            {info.words
              .filter((w: Any) => w.confidence < 72)
              .map((w: Any) => w.word + ' (' + Math.round(w.confidence) + '%)')
              .join(' · ') || '—'}
          </p>
        </details>
      )}
    </div>
  )
}
