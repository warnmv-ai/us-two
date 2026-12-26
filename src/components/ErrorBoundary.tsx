import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UsTwo ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg-canvas)] p-6 text-center">
          <div className="glass-panel max-w-md rounded-3xl p-7 space-y-4">
            <h1 className="font-display text-2xl text-[var(--text-primary)]">Something paused unexpectedly</h1>
            <p className="text-xs text-[var(--text-secondary)] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary min-h-[44px] rounded-2xl px-6 text-sm font-semibold"
            >
              Reload UsTwo
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
