import { RefreshCw } from 'lucide-react'
import ApiStatus from '../components/ui/ApiStatus'
import Button from '../components/ui/Button'
import { Heading, Panel } from '../components/ui/Screen'
import { useApiQuery } from '../hooks/useApiQuery'
import { request } from '../services/apiData'

async function loadAnalytics(signal) {
  const data = await request('/api/v1/dashboard/ds-token', { signal })
  const url = data?.embed_url
  return { embedUrl: data?.streamlit_status === 'ok' && typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null }
}

export default function AnalitikDS() {
  const analytics = useApiQuery(loadAnalytics)
  const embedUrl = analytics.value?.embedUrl
  const loading = !analytics.value && !analytics.error
  const reload = <Button variant="secondary" onClick={analytics.reload}><RefreshCw size={16} aria-hidden="true" />Muat ulang</Button>

  return <>
    <Heading title="Analitik DS" className="heading-compact">{embedUrl && reload}</Heading>
    {loading ? <ApiStatus label="Memuat Dasbor Analitik DS…" /> : embedUrl ? (
      <Panel>
        <iframe className="block h-[max(540px,75dvh)] w-full rounded-lg" title="Dasbor Analitik DS" src={embedUrl}
          referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" />
      </Panel>
    ) : <Panel className="grid justify-items-center gap-4 py-8 text-center">
      <p role={analytics.error ? 'alert' : 'status'}>{analytics.error
        ? 'Dasbor Analitik DS belum bisa dimuat. Coba lagi.'
        : 'Dasbor Analitik DS sedang tidak aktif. Coba lagi nanti.'}</p>
      {reload}
    </Panel>}
  </>
}
