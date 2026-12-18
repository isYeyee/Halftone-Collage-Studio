import { useEffect, useRef, useState } from 'react'
import { asset } from '../photos'

/** logo.svg fills from black to white like rising water: 0 % is all black, 100 % all white. */
export function LiquidLogo({ progress }: { progress: number }) {
  const [shown, setShown] = useState(0)
  const target = useRef(progress)
  target.current = progress

  useEffect(() => {
    let frame = 0
    const tick = () => {
      setShown((s) => {
        const d = target.current - s
        return d < 0.001 ? target.current : s + d * 0.07
      })
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  const mask = `url("${asset('assets/logo.svg')}") center / contain no-repeat`
  const percent = Math.round(shown * 100)
  return (
    <div
      role="progressbar"
      aria-label="Cutting out your photos"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="relative size-32 overflow-hidden bg-black md:size-44"
      style={{ mask, WebkitMask: mask }}
    >
      {/* Wave crest sits 8 % above the water line, so start below the logo and end above it. */}
      <div className="absolute inset-x-0 top-full h-[120%]" style={{ transform: `translateY(${-shown * 92}%)` }}>
        <svg className="wave absolute top-0 left-0 h-[8%] w-[200%]" viewBox="0 0 400 20" preserveAspectRatio="none" aria-hidden>
          <path d="M0 10Q25 0 50 10T100 10T150 10T200 10T250 10T300 10T350 10T400 10V21H0Z" fill="#fff" />
        </svg>
        <div className="absolute inset-x-0 top-[7%] bottom-0 bg-white" />
      </div>
    </div>
  )
}
