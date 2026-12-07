import { Eye, Pencil, ArrowLeft } from 'lucide-react'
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
import { roles } from '../services/access'
import { createUser, listUsers, updateUser } from '../services/userService'
import { contains } from '../utils/format'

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
  return { users, error, reload: () => setVersion(value => value + 1) }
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
    {!users ? <LoadStatus error={error} reload={reload} /> : <Panel title={'Daftar akun · ' + rows.length + ' dari ' + users.length}><DataTable rows={rows} columns={[
      ['Nama karyawan', row => <strong>{row.name}<small>{row.email}</small></strong>], ['Nama pengguna', row => row.username],
      ['Peran', row => row.role], ['Status', badge],
      ['Pilihan', row => <div className="actions table-record-actions">
        <Link className="button table-action-icon table-action-detail" to={row.id} aria-label={'Detail akun ' + row.name} title="Detail"><Eye size={16} aria-hidden="true" /></Link>
        <Link className="button table-action-icon table-action-edit" to={row.id + '/edit'} aria-label={'Ubah akun ' + row.name} title="Ubah"><Pencil size={16} aria-hidden="true" /></Link>
      </div>],
    ]} /></Panel>}
  </>
}

export function PenggunaEditor({ create = false }) {
  const { id, mode } = useParams()
  const navigate = useNavigate()
  const { notify, session } = useDemo()
  const { users, error, reload } = useUsers(!create)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const statusLock = useRef(false)
  const createRequest = useRef(null)
  const record = users?.find(user => user.id === id)
  if (!create && !users) return <LoadStatus error={error} reload={reload} />
  if (!create && !record) return <Panel title="Akun tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const edit = create || mode === 'edit'
  const fields = [
    { key: 'name', label: 'Nama lengkap', required: true, minLength: 2, maxLength: 100 },
    ...(create || !edit ? [{ key: 'username', label: 'Nama pengguna', required: true, pattern: '[a-zA-Z0-9_.-]{3,50}', title: '3–50 huruf, angka, titik, garis bawah, atau tanda hubung' }] : []),
    { key: 'email', label: 'Email (opsional)', type: 'email', maxLength: 120 },
    ...(!edit ? [{ key: 'role', label: 'Peran' }] : []),
    ...(edit ? [{ key: 'password', label: create ? 'Kata sandi awal' : 'Kata sandi baru (opsional)', type: 'password', required: create, minLength: 8, maxLength: 128, autoComplete: 'new-password' }] : []),
  ]
  async function submit(values) {
    const name = values.name.trim()
    if (name.length < 2) return notify('Nama lengkap minimal 2 karakter.', true)
    if (values.password && values.password.toLowerCase() === (create ? values.username : record.username).trim().toLowerCase()) return notify('Kata sandi tidak boleh sama dengan nama pengguna.', true)
    try {
      if (create) {
        const fingerprint = JSON.stringify(values)
        if (!createRequest.current || createRequest.current.fingerprint !== fingerprint) createRequest.current = { fingerprint, id: crypto.randomUUID() }
        await createUser(values, createRequest.current.id)
      } else {
        const payload = { full_name: name, email: values.email.trim() || null }
        if (values.password) payload.password = values.password
        await updateUser(id, payload)
      }
      notify(create ? 'Akun karyawan berhasil dibuat.' : 'Akun berhasil diperbarui.')
      navigate(back)
    } catch (err) {
      notify(errorMessage(err), true)
    }
  }
  async function changeStatus() {
    if (statusLock.current) return
    statusLock.current = true
    setBusy(true)
    try {
      await updateUser(id, { is_active: !record.active })
      setConfirm(false)
      notify('Status akun diperbarui.')
      if (session.accountId === id && record.active) navigate('/')
      else reload()
    } catch (err) {
      notify(errorMessage(err), true)
    } finally {
      statusLock.current = false
      setBusy(false)
    }
  }
  return <><RecordEditor key={id + mode} title={create ? 'Tambah akun karyawan' : edit ? 'Edit akun karyawan' : 'Detail akun karyawan'} section="Informasi akun" fields={fields} record={record} back={back} onSave={edit ? submit : undefined} summary={record && badge(record)}>
    <div className="actions mt-5"><Link className="button secondary" to={back + '/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link><Button variant="danger-button" onClick={() => setConfirm(true)}>{record?.active ? 'Nonaktifkan akun' : 'Aktifkan akun'}</Button></div>
  </RecordEditor>{confirm && <Modal title={record.active ? 'Nonaktifkan akun' : 'Aktifkan akun'} onClose={() => { if (!busy) setConfirm(false) }}>
    <p>Ubah status akun {record.name}?</p>
    <div className="actions mt-5"><Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>Kembali</Button><Button variant="danger-button" loading={busy} onClick={changeStatus}>Konfirmasi</Button></div>
  </Modal>}</>
}
