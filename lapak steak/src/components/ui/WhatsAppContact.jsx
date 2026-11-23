import { ownerWhatsApp } from '../../utils/whatsApp'

export default function WhatsAppContact() {
  const label = ownerWhatsApp ? 'Hubungi pemilik via WhatsApp' : 'Nomor WhatsApp pemilik belum tersedia'
  const icon = <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20.5 11.8a8.6 8.6 0 0 1-12.7 7.6L3.5 20.5l1.1-4.2a8.6 8.6 0 1 1 15.9-4.5Z" />
    <path d="M9.3 8.1c-.4-.4-1.1-.3-1.4.2-.7 1.2.4 3.2 1.9 4.7s3.5 2.6 4.7 1.9c.5-.3.6-1 .2-1.4l-1.3-1-1 .7c-.9-.5-1.7-1.3-2.2-2.2l.7-1-1.6-1.9Z" fill="currentColor" stroke="none" />
  </svg>
  const className = 'inline-flex size-11 items-center justify-center rounded-xl bg-[#087b54] text-white align-middle'
  return ownerWhatsApp
    ? <a className={className} href={ownerWhatsApp} target="_blank" rel="noreferrer" aria-label={label} title={label}>{icon}</a>
    : <span className={className + ' opacity-60'} role="img" aria-label={label} title={label}>{icon}</span>
}
