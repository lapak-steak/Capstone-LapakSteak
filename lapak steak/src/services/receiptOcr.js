import { createWorker } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import languagePath from '@tesseract.js-data/ind/4.0.0_best_int/ind.traineddata.gz?url'

export async function createReceiptWorker(logger) {
  const response = await fetch(languagePath)
  if (!response.ok) throw new Error('Data bahasa pemindai tidak dapat dimuat.')
  const data = new Uint8Array(await response.arrayBuffer())
  return new Promise((resolve, reject) => {
    createWorker([{ code: 'ind', data }], 1, { workerPath, corePath, logger, errorHandler: reject }).then(resolve, reject)
  })
}
