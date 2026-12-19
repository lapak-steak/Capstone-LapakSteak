import { Component } from 'react'
import Button from './Button'
import { Panel } from './Screen'

export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children

    return <main className="session-loading">
      <Panel title="Aplikasi gagal ditampilkan">
        <p role="alert">Muat ulang halaman untuk melanjutkan.</p>
        <Button className="mt-4" onClick={() => window.location.reload()}>Muat ulang</Button>
      </Panel>
    </main>
  }
}
