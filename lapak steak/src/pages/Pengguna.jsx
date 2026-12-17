import { Pencil, ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import RecordEditor from '../components/ui/RecordEditor'
import Modal from '../components/ui/Modal'
import LoadingState from '../components/ui/LoadingState'
import { OWNER, roles } from '../services/access'
import { createUser, listUsers, updateUser } from '../services/userService'
import { contains, number } from '../utils/format'
import { mapUserFormApiError } from '../utils/formValidation'

const back = '/pengguna'
const badge = row => <Badge tone={row.active ? 'green' : 'neutral'}>{row.active ? 'Aktif' : 'Nonaktif'}</Badge>
const errorMessage = error => error.response?.data?.message || (error.response ? error.message : 'Tidak dapat terhubung ke server. Periksa koneksi backend.')

function useUsers(enabled = true) {
  const [users, setUsers] = useState(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    setUsers(null)
    setError('')
    listUsers().then(result => { if (active) setUsers(result) }).catch(err => { if (active) setError(errorMessage(err)) })
    return () => { active = false }
  }, [enabled, version])
  return { users, setUsers, error, reload: () => setVersion(value => value + 1) }
}

function LoadStatus({ error, reload }) {
  if (error) return <Panel><p role="alert">{error}</p><Button className="mt-3" variant="secondary" onClick={reload}>Coba lagi</Button></Panel>
  return <Panel><LoadingState label="Memuat data pengguna…" /></Panel>
}

export default function Pengguna() {
  const { users, error, reload } = useUsers()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('Semua peran')
  const [status, setStatus] = useState('Semua status')
  const rows = users?.filter(row => contains(search, row.name, row.username, row.email) && (role === 'Semua peran' || role === row.role) && (status === 'Semua status' || (status === 'Aktif') === row.active))
  return <>
    <Heading title="Kelola Akun"><Link className="button primary" to="baru">Tambah Akun Karyawan</Link></Heading>
    <Panel title="Pencarian dan filter akun"><div className="toolbar">
      <Input type="search" aria-label="Cari akun" placeholder="Cari nama atau akun..." value={search} onChange={event => setSearch(event.target.value)} />
      <Input aria-label="Peran" options={['Semua peran', ...roles]} value={role} onChange={event => setRole(event.target.value)} />
      <Input aria-label="Status" options={['Semua status', 'Aktif', 'Nonaktif']} value={status} onChange={event => setStatus(event.target.value)} />
    </div></Panel>
    {!users ? <LoadStatus error={error} reload={reload} /> : <Panel>
      <DataTable title="Daftar akun" count={rows.length === users.length
        ? `${number(users.length)} akun` : `${number(rows.length)} dari ${number(users.length)} akun`}
        resetKey={JSON.stringify([search, role, status])} rows={rows} columns={[
        ['Nama lengkap', row => <strong>{row.name}<small>{row.email}</small></strong>], ['Nama pengguna', row => row.username],
        ['Peran', row => row.role], ['Status', badge],
        ['Pilihan', row => <Link className="button table-action-icon table-action-edit" to={row.id + '/edit'} aria-label={'Ubah akun ' + row.name} title="Ubah"><Pencil size={16} aria-hidden="true" /></Link>],
      ]} />
    </Panel>}
  </>
}

export function PenggunaEditor({ create = false }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { session, notify, endSession, updateSessionName } = useDemo()
  const { users, setUsers, error, reload } = useUsers(!create)
  const [confirm, setConfirm] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const statusLock = useRef(false)
  const createRequest = useRef(null)
  const record = users?.find(user => user.id === id)
  if (!create && !users) return <LoadStatus error={error} reload={reload} />
  if (!create && !record) return <Panel title="Akun tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const canChangeStatus = record && !(record.role === OWNER && record.active)
  function clearFieldError(...keys) {
    setFormError('')
    setFieldErrors(previous => {
      if (!keys.some(key => previous[key])) return previous
      const next = { ...previous }
      for (const key of keys) delete next[key]
      return next
    })
  }
  const fields = [
    { key: 'name', label: 'Nama lengkap', required: true, minLength: 2, maxLength: 100, autoComplete: 'name',
      error: fieldErrors.name, onChange: () => clearFieldError('name') },
    create ? { key: 'username', label: 'Nama pengguna', required: true, autoComplete: 'username', pattern: '[a-zA-Z0-9_.\\-]{3,50}', title: '3–50 huruf, angka, titik, garis bawah, atau tanda hubung',
      error: fieldErrors.username, onChange: () => clearFieldError('username') }
      : { key: 'username', label: 'Nama pengguna', readOnly: true, autoComplete: 'username' },
    { key: 'email', label: 'Email (opsional)', type: 'email', maxLength: 120, autoComplete: 'email',
      error: fieldErrors.email, onChange: () => clearFieldError('email') },
    { key: 'password', label: create ? 'Kata sandi awal' : 'Kata sandi baru (opsional)', type: 'password', required: create,
      minLength: 8, maxLength: 128, autoComplete: 'new-password', wide: true, revealPassword: true,
      hint: create ? undefined : 'Kosongkan jika tidak ingin mengganti sandi',
      error: fieldErrors.password, onChange: () => clearFieldError('password', 'passwordConfirmation') },
    { key: 'passwordConfirmation', label: create ? 'Konfirmasi kata sandi awal' : 'Konfirmasi kata sandi baru', type: 'password',
      required: create, maxLength: 128, autoComplete: 'new-password', wide: true, revealPassword: create,
      error: fieldErrors.passwordConfirmation, onChange: () => clearFieldError('password', 'passwordConfirmation') },
  ]
  async function submit(values) {
    const name = values.name.trim()
    if (name.length < 2) {
      setFieldErrors({ name: 'Nama lengkap minimal 2 karakter.' })
      setFormError('')
      return
    }
    if (values.password !== values.passwordConfirmation) {
      setFieldErrors({ passwordConfirmation: values.password ? `Konfirmasi harus sama dengan kata sandi ${create ? 'awal' : 'baru'}.` : 'Isi kata sandi baru atau kosongkan kedua kolom.' })
      setFormError('')
      return
    }
    if (values.password && values.password.toLowerCase() === (create ? values.username : record.username).trim().toLowerCase()) {
      setFieldErrors({ password: 'Kata sandi tidak boleh sama dengan nama pengguna.' })
      setFormError('')
      return
    }
    setFieldErrors({})
    setFormError('')
    try {
      if (create) {
        const fingerprint = JSON.stringify(values)
        if (!createRequest.current || createRequest.current.fingerprint !== fingerprint) createRequest.current = { fingerprint, id: crypto.randomUUID() }
        await createUser(values, createRequest.current.id)
      } else {
        const payload = { full_name: name, email: values.email.trim() || null }
        if (values.password) payload.password = values.password
        const updated = await updateUser(id, payload)
        if (updated.id === session.accountId) {
          if (values.password) {
            endSession()
            notify('Kata sandi diperbarui. Silakan masuk kembali.')
            return
          }
          if (updated.name !== session.name) updateSessionName(updated.id, updated.name)
        }
      }
      notify(create ? 'Akun karyawan berhasil dibuat.' : 'Akun berhasil diperbarui.')
      navigate(back)
    } catch (err) {
      const mapped = mapUserFormApiError(err)
      setFieldErrors(mapped.fieldErrors)
      setFormError(mapped.formError)
      const toastMsg = Object.values(mapped.fieldErrors)[0] || mapped.formError
      if (toastMsg) notify(toastMsg, true)
    }
  }
  async function changeStatus() {
    if (!canChangeStatus || statusLock.current) return
    statusLock.current = true
    setBusy(true)
    try {
      const updated = await updateUser(id, { is_active: !record.active })
      setUsers(previous => previous.map(user => user.id === updated.id ? updated : user))
      setConfirm(false)
      notify('Status akun diperbarui.')
    } catch (err) {
      notify(errorMessage(err), true)
    } finally {
      statusLock.current = false
      setBusy(false)
    }
  }
  return <><RecordEditor key={id} title={create ? 'Tambah akun karyawan' : 'Edit akun pengguna'} section="Informasi akun" fields={fields}
    record={record} back={back} onSave={submit} pending={busy} formError={formError || undefined} summary={record && <div className="grid gap-4">
      <dl className="grid gap-3">
        <div><dt className="text-sm">Peran</dt><dd className="mt-1 font-semibold">{record.role}</dd></div>
        <div><dt className="text-sm">Status</dt><dd className="mt-1">{badge(record)}</dd></div>
      </dl>
      {canChangeStatus && <Button className="justify-self-start" variant={record.active ? 'danger-outline' : 'secondary'} disabled={busy} onClick={() => setConfirm(true)}>{record.active ? 'Nonaktifkan akun' : 'Aktifkan akun'}</Button>}
    </div>} />
  {confirm && canChangeStatus && <Modal title={record.active ? 'Nonaktifkan akun' : 'Aktifkan akun'} onClose={() => { if (!busy) setConfirm(false) }}>
    <p>Ubah status akun {record.name}?</p>
    <div className="actions mt-5"><Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>Kembali</Button><Button variant="danger-button" loading={busy} onClick={changeStatus}>Konfirmasi</Button></div>
  </Modal>}</>
}
