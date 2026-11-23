const configuredNumber = import.meta.env.VITE_SUPPORT_WHATSAPP?.trim() ?? ''
const digits = configuredNumber.replace(/\D/g, '')
const number = digits.startsWith('0') ? '62' + digits.slice(1) : digits

export const ownerWhatsApp = /^[1-9]\d{7,14}$/.test(number) ? 'https://wa.me/' + number : null
