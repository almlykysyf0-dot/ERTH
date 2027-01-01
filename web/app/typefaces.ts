import type { T } from './common'
export const fonts = {
  cairo: ['Cairo', 'القاهرة'],
  reem: ['Reem Kufi', 'ريم كوفي'],
  amiri: ['Amiri', 'أميري'],
  tajawal: ['Tajawal', 'تجوّل'],
  naskh: ['Noto Naskh Arabic', 'نسخ'],
  lalezar: ['Lalezar', 'لاله زار'],
  lateef: ['Lateef', 'لطيف'],
  plex: ['IBM Plex Sans Arabic', 'آي بي إم بلكس'],
  playfair: ['Playfair Display', 'بلايفير'],
  montserrat: ['Montserrat', 'مونتسيرات'],
} as const
export type CustomFont = `custom_${string}`
export type Typeface = keyof typeof fonts | CustomFont
export type FontRecord = { key: CustomFont; name: string; data: ArrayBuffer }
const installed = new Map<CustomFont, string>()
function openFonts(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('erth-editor-fonts', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('faces', { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function install(row: FontRecord) {
  if (installed.has(row.key)) return
  const face = await new FontFace(row.key, row.data).load()
  document.fonts.add(face)
  installed.set(row.key, row.name)
}
export async function storeFont(file: File) {
  if (!/\.(woff2?|ttf|otf)$/i.test(file.name) || !file.size) throw Error('format')
  if (file.size > 10 * 1024 * 1024) throw Error('limit')
  const data = await file.arrayBuffer()
  const key: CustomFont = `custom_${crypto.randomUUID().replaceAll('-', '')}`
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80)
  const row = { data, key, name }
  await install(row)
  const db = await openFonts()
  try {
    await new Promise<void>((ok, fail) => {
      const tx = db.transaction('faces', 'readwrite')
      tx.objectStore('faces').put(row)
      tx.oncomplete = () => ok()
      tx.onabort = () => fail(Error('storage'))
    })
  } finally {
    db.close()
  }
  return key
}
export async function userFonts() {
  const db = await openFonts()
  const rows = await new Promise<FontRecord[]>((ok, fail) => {
    const request = db.transaction('faces').objectStore('faces').getAll()
    request.onerror = () => fail(request.error)
    request.onsuccess = () => ok(request.result)
  }).finally(() => db.close())
  await Promise.allSettled(rows.map(install))
  return Array.from(installed.keys())
}
export async function loadFont(font: Typeface) {
  if (!font.startsWith('custom_') || installed.has(font as CustomFont)) return
  const db = await openFonts()
  const row = await new Promise<FontRecord | undefined>((ok, fail) => {
    const r = db.transaction('faces').objectStore('faces').get(font)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  }).finally(() => db.close())
  if (row) await install(row)
}
export function available(font: Typeface) {
  return !font.startsWith('custom_') || installed.has(font as CustomFont)
}
export const fontEntries = Object.keys(fonts) as Typeface[]
export function family(font: Typeface = 'plex') {
  const name = /^custom_[a-f0-9]{32}$/.test(font)
    ? font
    : fonts[font as keyof typeof fonts]?.[0] || fonts.plex[0]
  return '"' + name + '","IBM Plex Sans Arabic","Inter Variable",sans-serif'
}
export function fontLabel(font: Typeface, t: T) {
  const preset = fonts[font as keyof typeof fonts]
  return preset ? t(preset[1], preset[0]) : installed.get(font as CustomFont) || t('خط محلي', 'Local font')
}
export const fontStyle = (font: Typeface = 'plex', weight: number, size: number) =>
  weight + ' ' + Math.max(1, size) + 'px ' + family(font)
