import { Component, type ReactNode } from 'react'

/** Shows a way out instead of a blank page when rendering fails. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {}
  static getDerivedStateFromError = (error: unknown) => ({ error: error ?? new Error('Unknown error') })

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <>
        <div className="page-bg" />
        <div role="alert" className="page mx-auto grid min-h-dvh place-items-center">
          <div className="shell hairline flex w-full max-w-md flex-col gap-4 rounded-2xl p-6 text-center">
            <h1 className="font-medium">Something went wrong</h1>
            <p className="text-white/75">The poster could not be drawn. Your photos never left this device.</p>
            <p className="text-xs wrap-anywhere text-white/60">{error instanceof Error ? error.message : String(error)}</p>
            <button type="button" onClick={() => this.setState({ error: undefined })} className="h-11 rounded-lg bg-white font-medium text-black">
              Start again
            </button>
          </div>
        </div>
      </>
    )
  }
}
