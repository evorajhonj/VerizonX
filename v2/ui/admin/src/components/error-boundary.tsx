import * as React from "react"
import { AlertTriangle, Copy, Home, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"

interface ErrorBoundaryProps {
  children: React.ReactNode
  resetKey?: string
  scope?: string
  onReturnHome?: () => void
}

interface ErrorBoundaryState {
  error: Error | null
  componentStack: string
}

export class SectionErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null, componentStack: "" }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.setState({
      error,
      componentStack: info.componentStack ?? "",
    })
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null, componentStack: "" })
    }
  }

  handleReset = () => {
    this.setState({ error: null, componentStack: "" })
  }

  handleCopy = async () => {
    const { error, componentStack } = this.state
    if (!error) return
    const text = [
      `Scope: ${this.props.scope ?? "root"}`,
      `Error: ${error.name}: ${error.message}`,
      error.stack ? `\nStack:\n${error.stack}` : "",
      componentStack ? `\nComponent Tree:${componentStack}` : "",
    ]
      .filter(Boolean)
      .join("\n")
    try {
      await navigator.clipboard.writeText(text)
      toast.success("Diagnostic trace copied")
    } catch {
      toast.error("Clipboard unavailable")
    }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="rounded-xl border border-destructive/30 bg-card p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertTriangle className="size-4.5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              {this.props.scope
                ? `${this.props.scope} view crashed`
                : "Unexpected interface error"}
            </h2>
            <p className="text-xs font-mono text-muted-foreground break-words">
              {error.message || "Unhandled render exception"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button size="sm" onClick={this.handleReset}>
            <RotateCcw />
            Retry view
          </Button>
          {this.props.onReturnHome && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                this.handleReset()
                this.props.onReturnHome?.()
              }}
            >
              <Home />
              Overview
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => void this.handleCopy()}>
            <Copy />
            Copy trace
          </Button>
        </div>
      </div>
    )
  }
}
