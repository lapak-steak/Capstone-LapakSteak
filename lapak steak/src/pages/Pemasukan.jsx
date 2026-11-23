import { ArrowLeft, Pencil, CircleX, Download } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../components/ui/Button'
import Confirm from '../components/ui/Confirm'
import RecordEditor from '../components/ui/RecordEditor'
import { Panel } from '../components/ui/Screen'
import { dateOffset } from '../data/mockInventory'
import { useRecordRoute } from '../hooks/useRecordRoute'
import { removeRecord } from '../services/demoService'
import { incomeCategories, readReceipt, receiptMethods, saveIncome } from '../services/financeService'
import { dateLabel, money } from '../utils/format'

const back = '/keuangan'
const select = values => [{ id: '', name: 'Pilih…' }, ...values]

export default function Pemasukan({ create = false }) {
  const { id, mode, record, save, notify } = useRecordRoute('incomes', back)
  const [cancel, setCancel] = useState(false)
  const [pending, setPending] = useState(false)
  const saving = useRef(false)
  if (!create && !record) return <Panel title="Pemasukan tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const edit = create || mode === 'edit'
  const fields = [
    { key: 'date', label: 'Tanggal pemasukan', type: 'date', required: true, max: dateOffset(), initial: dateOffset(), display: dateLabel },
    { key: 'category', label: 'Kategori pemasukan', options: select(incomeCategories), required: true },
    { key: 'name', label: 'Keterangan pemasukan', required: true, maxLength: 120, wide: true },
    { key: 'amount', label: 'Nominal pemasukan (Rp)', type: 'number', required: true, min: 1, placeholder: 'Rp 0', display: money },
    { key: 'method', label: 'Metode penerimaan', options: select(receiptMethods), required: true },
    { key: 'source', label: 'Diterima dari', required: true, maxLength: 120, wide: true },
    {
      key: 'receipt', label: 'Bukti penerimaan (opsional, maks. 1 MB)', type: 'file', wide: true, accept: 'image/jpeg,image/png,image/webp,application/pdf',
      display: receipt => receipt && <a className="button secondary compact" href={receipt.dataUrl} download={receipt.name}><Download size={16} aria-hidden="true" />{receipt.name}</a>,
    },
  ]
  async function submit({ receipt, ...values }) {
    if (saving.current) return
    saving.current = true
    setPending(true)
    try {
      const uploaded = await readReceipt(receipt)
      save(() => saveIncome({ ...values, receipt: uploaded ?? record?.receipt }, id), 'Pemasukan disimpan.')
    } catch (error) {
      notify(error.message, true)
    } finally {
      saving.current = false
      setPending(false)
    }
  }
  return <>
    <RecordEditor compact={edit} title={create ? 'Catat pemasukan' : edit ? 'Ubah pemasukan' : 'Detail pemasukan'}
      section={create ? 'Catat uang masuk untuk laporan keuangan Lapak Steak.' : 'Informasi pemasukan'}
      fields={fields} record={record} back={back} onSave={edit ? submit : undefined} pending={pending} submitLabel="Simpan pemasukan">
      <div className="actions mt-5">
        <Link className="button secondary" to={back + '/pemasukan/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link>
        <Button variant="danger-button" onClick={() => setCancel(true)}><CircleX size={16} aria-hidden="true" />Batalkan pemasukan</Button>
      </div>
    </RecordEditor>
    {cancel && <Confirm title="Batalkan pemasukan" label="Batalkan pemasukan" onClose={() => setCancel(false)}
      onConfirm={() => save(() => removeRecord('incomes', id), 'Pemasukan dibatalkan.')}>Batalkan pencatatan {record.name}?</Confirm>}
  </>
}
