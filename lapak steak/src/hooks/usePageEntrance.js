import { useLayoutEffect, useRef } from 'react'

export function usePageEntrance(pathname) {
  const content = useRef(null)
  useLayoutEffect(() => {
    if (!content.current?.animate) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (preference.matches) return
    const sections = Array.from(content.current.children)
    const animations = sections.map((section, index) => section.animate(
      [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 260, delay: Math.min(index, 3) * 35, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'backwards' },
    ))
    const stop = () => { if (preference.matches) animations.forEach(animation => animation.cancel()) }
    preference.addEventListener('change', stop)
    return () => {
      preference.removeEventListener('change', stop)
      animations.forEach(animation => animation.cancel())
    }
  }, [pathname])
  return content
}
