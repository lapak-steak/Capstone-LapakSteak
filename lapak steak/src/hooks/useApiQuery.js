import { useEffect, useRef, useState } from 'react'
import { apiError } from '../services/inventoryService'

export function useApiQuery(load) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!load) return
    const controller = new AbortController()
    load(controller.signal).then(value => {
      if (!controller.signal.aborted) setResult({ load, attempt, value, error: undefined, status: undefined })
    }).catch(error => {
      if (!controller.signal.aborted) {
        setResult(prev => ({
          load,
          attempt,
          value: prev?.load === load ? prev.value : undefined,
          error: apiError(error),
          status: error.response?.status,
          retryAfter: error.response?.headers?.['retry-after'],
        }))
      }
    })
    return () => controller.abort()
  }, [load, attempt])
  const sameLoad = result?.load === load
  const current = sameLoad && result.attempt === attempt ? result : null
  const preservedValue = current ? current.value : (sameLoad ? result.value : undefined)
  return {
    value: preservedValue,
    error: current?.error,
    status: current?.status,
    retryAfter: current?.retryAfter,
    loading: Boolean(load) && !current,
    reload: () => setAttempt(value => value + 1),
  }
}

export function useRequestKey(scope) {
  const request = useRef(null)
  return data => {
    const payload = JSON.stringify([scope, data])
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() }
    return request.current.id
  }
}
