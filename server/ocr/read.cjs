const { createWorker, OEM } = require('tesseract.js')
const fs = require('node:fs'),
  path = require('node:path'),
  zlib = require('node:zlib')
;(async () => {
  const folder = process.argv[3]
  for (const lang of ['ara', 'eng']) {
    const { langPath } = require('@tesseract.js-data/' + lang)
    const raw = fs.readFileSync(path.join(langPath, lang + '.traineddata.gz'))
    fs.writeFileSync(path.join(folder, lang + '.traineddata'), zlib.gunzipSync(raw))
  }
  const w = await createWorker(['eng', 'ara'], OEM.LSTM_ONLY, {
    langPath: folder,
    gzip: false,
    cacheMethod: 'none',
  })
  try {
    await w.setParameters({ tessedit_pageseg_mode: '3', user_defined_dpi: '300' })
    const { data } = await w.recognize(process.argv[2], {}, { text: false, blocks: true })
    const lines = (data.blocks || []).flatMap((block) =>
      block.paragraphs.flatMap((paragraph) =>
        paragraph.lines.map((line) =>
          line.words.map((w) => ({ word: w.text, box: w.bbox, confidence: w.confidence })),
        ),
      ),
    )
    process.stdout.write(JSON.stringify(lines))
  } finally {
    await w.terminate()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
