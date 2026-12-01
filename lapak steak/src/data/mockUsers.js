import { OWNER, EMPLOYEE } from '../services/access'

export const demoPassword = 'demo1234'
export const users = [
  ['Yulia Agustin','yulia','Pemilik Usaha'], ['Budi Santoso','budi','Kasir'], ['Siti Rahma','siti','Admin'],
  ['Dewi Lestari','dewi','Karyawan Dapur'], ['Rizki Putra','rizki','Kasir'], ['Nabila Putri','nabila','Karyawan Dapur'],
  ['Andi Pratama','andi','Admin'], ['Rina Wati','rina','Kasir'],
].map(([name, username], i) => ({ id: String(i + 1), name, username, email: username + '@lapaksteak.demo', role: i === 0 ? OWNER : EMPLOYEE, active: i < 7 }))
