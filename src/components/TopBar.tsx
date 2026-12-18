import { asset } from '../photos'

export function TopBar() {
  return (
    <header className="shell hairline flex items-center justify-center gap-2 rounded-2xl py-4">
      <img src={asset('assets/logo.svg')} alt="" className="size-6 md:size-8" />
      <h1 className="text-xs font-light md:text-base">Halftone Collage Studio</h1>
    </header>
  )
}
