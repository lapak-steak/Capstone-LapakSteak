import { Eye, Pencil, ArrowLeft, KeyRound } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import RecordEditor from '../components/ui/RecordEditor'
import Confirm from '../components/ui/Confirm'
import { useRecordRoute } from '../hooks/useRecordRoute'
import { roles, EMPLOYEE } from '../services/access'
import { saveRecord } from '../services/demoService'
import { contains } from '../utils/format'

const back = '/pengguna'
const badge = row => <Badge tone={row.active ? 'green' : 'neutral'}>{row.active ? 'Aktif' : 'Nonaktif'}</Badge>

export default function Pengguna() {
  const { data } = useDemo()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('Semua peran')
  const [status, setStatus] = useState('Semua status')
  const rows = data.users.filter(row => contains(search, row.name, row.username, row.email) && (role === 'Semua peran' || role === row.role) && (status === 'Semua status' || (status === 'Aktif') === row.active))
  return <>
    <Heading title="Kelola Akun"><Link className="button primary" to="baru">Tambah Akun Karyawan</Link></Heading>
    <Panel title="Pencarian dan filter akun"><div className="toolbar"><Input type="search" aria-label="Cari akun" placeholder="Cari nama atau akun..." value={search} onChange={event => setSearch(event.target.value)} /><Input aria-label="Peran" options={['Semua peran', ...roles]} value={role} onChange={event => setRole(event.target.value)} /><Input aria-label="Status" options={['Semua status', 'Aktif', 'Nonaktif']} value={status} onChange={event => setStatus(event.target.value)} /></div></Panel>
    <Panel title={'Daftar akun · ' + rows.length + ' dari ' + data.users.length}><DataTable rows={rows} columns={[
      ['Nama karyawan', row => <strong>{row.name}<small>{row.email}</small></strong>], ['Nama pengguna', row => row.username],
      ['Peran', row => row.role], ['Status', badge],
      ['Pilihan', row => <div className="actions"><Link className="button secondary compact" to={row.id}><Eye size={16} aria-hidden="true" />Detail</Link><Link className="button secondary compact" to={row.id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link></div>],
    ]} /></Panel>
  </>
}

export function PenggunaEditor({ create = false }) {
  const { data, record, id, mode, save, notify } = useRecordRoute('users', back)
  const [action, setAction] = useState('')
  if (!create && !record) return <Panel title="Akun tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const edit = create || mode === 'edit'
  const fields = [
    { key: 'name', label: 'Nama lengkap', required: true, maxLength: 120 },
    { key: 'username', label: 'Nama pengguna', required: true, pattern: '[a-zA-Z0-9_.]{3,40}', title: '3–40 huruf, angka, titik atau garis bawah' },
    { key: 'email', label: 'Email (opsional)', type: 'email' },
    { key: 'role', label: 'Peran', required: true, options: roles, initial: EMPLOYEE },
  ]
  function submit(values) {
    const name = values.name.trim()
    const username = values.username.trim().toLowerCase()
    const email = values.email.trim().toLowerCase()
    if (!name) return notify('Nama lengkap wajib diisi.', true)
    if (data.users.some(row => row.id !== id && (row.username.toLowerCase() === username || (email && row.email?.toLowerCase() === email)))) return notify('Nama pengguna atau email sudah digunakan.', true)
    save(() => saveRecord('users', { ...record, ...values, name, username, email: email || null, active: record?.active ?? true }, id), 'Akun disimpan.')
  }
  const toggleText = record?.active ? 'Nonaktifkan akun' : 'Aktifkan akun'
  return <><RecordEditor title={create ? 'Tambah akun karyawan' : edit ? 'Edit akun karyawan' : 'Detail akun karyawan'} section="Informasi akun" fields={fields} record={record} back={back} onSave={edit ? submit : undefined} summary={record && badge(record)}>
    <div className="actions mt-5"><Link className="button secondary" to={back + '/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link><Button variant="secondary" onClick={() => setAction('reset')}><KeyRound size={16} aria-hidden="true" />Reset sandi</Button><Button variant="danger-button" onClick={() => setAction('status')}>{toggleText}</Button></div>
  </RecordEditor>{action && <Confirm title={action === 'reset' ? 'Reset sandi demo' : toggleText} onClose={() => setAction('')} onConfirm={() => {
    if (action === 'reset') save(() => saveRecord('users', { ...record, resetRequestedAt: new Date().toISOString() }), 'Permintaan reset demo disimpan.')
    else save(() => saveRecord('users', { ...record, active: !record.active }), 'Status akun diperbarui.')
  }}>{action === 'reset' ? 'Catat permintaan reset sandi demo untuk ' : 'Ubah status akun '} {record.name}?</Confirm>}</>
}
