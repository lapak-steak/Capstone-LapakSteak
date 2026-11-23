import { useLayoutEffect, useRef } from 'react'

export function usePageEntrance(pathname) {
  const content = useRef(null)
  useLayoutEffect(() => {
    if (!content.current?.animate) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (preference.matches) return
    const animation = content.current.animate(
      [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 300, easing: 'cubic-bezier(.25,.46,.45,.94)' },
    )
    const stop = () => { if (preference.matches) animation.cancel() }
    preference.addEventListener('change', stop)
    return () => {
      preference.removeEventListener('change', stop)
      animation.cancel()
    }
  }, [pathname])
  return content
}
