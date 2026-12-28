import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  message: string;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { message: "" };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const detail = error instanceof Error && error.message ? error.message : "The studio hit a display error.";
    return { message: detail };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    console.error(error instanceof Error ? error.message : "The studio hit a display error.");
  }

  render() {
    if (!this.state.message) return this.props.children;
    return (
      <div className="ff-shell">
        <header className="ff-topbar">
          <div className="ff-brand">
            <strong>Fieldform</strong>
            <span>Custom outdoor gear, made to order</span>
          </div>
        </header>
        <div className="ff-notice">
          The page stayed open, but the studio could not display that design. {this.state.message}
        </div>
        <button className="ff-design-btn" type="button" onClick={() => this.setState({ message: "" })}>
          Back to the studio
        </button>
      </div>
    );
  }
}
