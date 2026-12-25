import { Component, type ErrorInfo, type ReactNode } from 'react';
import { PremkoriLogoIcon } from './BrandMark';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('PREMKORI UI Error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F6F4] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E2E8E3] rounded-2xl p-8 text-center">
            <div className="flex justify-center mb-4">
              <PremkoriLogoIcon size={48} />
            </div>
            <h1 className="font-display text-xl font-bold text-[#111816] mb-2">
              Something went wrong
            </h1>
            <p className="text-sm text-[#56635C] mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
