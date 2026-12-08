import { request } from './apiData'

const size = 160
const targetBytes = 15 * 1024
const maxUploadBytes = 512 * 1024
export const menuImageTypes = 'image/jpeg,image/png,image/webp'

export function menuPhotoSource(value) {
  if (!value) return null
  if (/^\/menu\/[\w-]+\.(?:jpe?g|png|webp)$/i.test(value)) {
    return import.meta.env.BASE_URL + value.slice(1).replace(/\.[^.]+$/, '.webp')
  }
  return isImageUrl(value) ? value : null
}

function isImageUrl(value) {
  if (typeof value !== 'string' || value.length > 255 || !/^https?:\/\//i.test(value)) return false
  try {
    return Boolean(new URL(value).hostname)
  } catch {
    return false
  }
}

async function compressMenuImage(file) {
  if (!menuImageTypes.split(',').includes(file.type) && (file.type || !/\.(jpe?g|png|webp)$/i.test(file.name))) {
    throw new Error('Pilih foto JPG, PNG, atau WebP.')
  }

  const objectUrl = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = objectUrl
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    context.imageSmoothingQuality = 'high'
    const { naturalWidth: width, naturalHeight: height } = image
    const crop = Math.min(width, height)
    context.drawImage(image, (width - crop) / 2, (height - crop) / 2, crop, crop, 0, 0, size, size)

    let blob
    for (const quality of [0.85, 0.72, 0.6, 0.48, 0.36]) {
      blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality))
      if (blob?.type !== 'image/webp') throw new Error('Browser ini belum bisa menyiapkan foto WebP.')
      if (blob.size <= targetBytes) return blob
    }
    if (blob.size <= maxUploadBytes) return blob
    throw new Error('Foto masih terlalu besar. Pilih foto lain.')
  } catch (error) {
    if (error.name === 'EncodingError') throw new Error('Foto tidak bisa dibaca. Pilih foto lain.')
    throw error
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function uploadMenuImage(file, key) {
  const data = new FormData()
  data.append('menu_image', await compressMenuImage(file), 'menu.webp')
  const response = await request('/api/v1/menus/upload-image', {
    method: 'post', data, headers: { 'Idempotency-Key': key }, timeout: 30000,
  })
  if (!isImageUrl(response?.image_url)) throw new Error('URL foto dari server tidak valid atau melebihi 255 karakter.')
  return response.image_url
}
