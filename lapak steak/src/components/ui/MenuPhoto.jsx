import { ImageOff } from 'lucide-react'
import { useState } from 'react'
import { menuPhotoSource } from '../../services/menuImage'

export default function MenuPhoto({ url }) {
  const src = menuPhotoSource(url)
  const [failed, setFailed] = useState(null)
  return <span className="menu-photo" aria-hidden="true">
    {src && failed !== src
      ? <img src={src} alt="" width="160" height="160" loading="lazy" decoding="async" onError={() => setFailed(src)} />
      : <ImageOff size={20} />}
  </span>
}
