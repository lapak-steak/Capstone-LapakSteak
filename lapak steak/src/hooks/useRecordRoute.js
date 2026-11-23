import { useNavigate, useParams } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'

export function useRecordRoute(collection, back) {
  const { id, mode } = useParams()
  const { data, run, notify } = useDemo()
  const navigate = useNavigate()
  const record = data[collection].find(row => row.id === id)
  const close = () => navigate(back)
  function save(action, message) { if (run(action, message)) close() }
  return { id, mode, record, close, save, data, notify }
}
