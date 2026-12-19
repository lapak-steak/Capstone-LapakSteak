import { ImageOff } from 'lucide-react'
import { useState } from 'react'
import { menuPhotoSource } from '../../services/menuImage'

function MenuThumbnail({ src }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <ImageOff size={20} />

  return <img src={src} alt="" width="160" height="160" loading="lazy" decoding="async" onError={() => setFailed(true)} />
}

export default function MenuPhoto({ url }) {
  const src = menuPhotoSource(url)
  return <span className="menu-photo" aria-hidden="true">
    <MenuThumbnail key={src} src={src} />
  </span>
}
