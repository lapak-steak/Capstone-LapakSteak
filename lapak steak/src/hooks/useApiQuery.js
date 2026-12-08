import { useEffect, useRef, useState } from 'react'
import { apiError } from '../services/inventoryService'

export function useApiQuery(load) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!load) return
    const controller = new AbortController()
    load(controller.signal).then(value => {
      if (!controller.signal.aborted) setResult({ load, attempt, value })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ load, attempt, error: apiError(error), status: error.response?.status })
    })
    return () => controller.abort()
  }, [load, attempt])
  const current = result?.load === load && result.attempt === attempt ? result : null
  return { value: current?.value, error: current?.error, status: current?.status, reload: () => setAttempt(value => value + 1) }
}

export function useRequestKey(scope) {
  const request = useRef(null)
  return data => {
    const payload = JSON.stringify([scope, data])
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() }
    return request.current.id
  }
}
