import { Panel } from './Screen'
import Button from './Button'
import LoadingState from './LoadingState'

export default function ApiStatus({ error, reload, label = 'Memuat data…' }) {
  return <Panel>{error
    ? <><p role="alert">{error}</p><Button className="mt-3" variant="secondary" onClick={reload}>Coba lagi</Button></>
    : <LoadingState label={label} />}</Panel>
}
