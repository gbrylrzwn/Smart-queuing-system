import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scopeName?: string;
  resetKey?: string | number;
  compact?: boolean;
  fullScreen?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      retryCount: 0,
    };
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const scope = this.props.scopeName || 'SmartQueue';
    console.error(`[ErrorBoundary:${scope}] Uncaught render error:`, error?.message || error, errorInfo?.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleResetComponent = (): void => {
    this.setState((prev) => ({
      hasError: false,
      retryCount: prev.retryCount + 1,
    }));
  };

  private handleReloadPage = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return <React.Fragment key={this.state.retryCount}>{this.props.children}</React.Fragment>;
    }

    const scopeLabel = this.props.scopeName ? `ברכיב ${this.props.scopeName}` : 'במסך זה';

    if (this.props.compact) {
      return (
        <div
          className="m-3 p-4 rounded-2xl border border-amber-200 bg-amber-50/90 text-right shadow-xs"
          dir="rtl"
          role="alert"
        >
          <p className="text-sm font-black text-amber-900">אירעה תקלה זמנית {scopeLabel}</p>
          <p className="text-xs text-amber-800 mt-1">
            הרכיב נתקל בשגיאה בלתי צפויה. שאר המערכת ממשיכה לפעול כרגיל.
          </p>
          <button
            type="button"
            onClick={this.handleResetComponent}
            className="mt-3 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl transition cursor-pointer"
          >
            רענן רכיב
          </button>
        </div>
      );
    }

    const containerClass = this.props.fullScreen
      ? 'min-h-screen bg-slate-50 flex items-center justify-center p-6'
      : 'min-h-[60vh] bg-slate-50 flex items-center justify-center p-6';

    return (
      <div className={containerClass} dir="rtl" role="alert">
        <div className="max-w-md w-full bg-white border border-slate-200/90 rounded-3xl shadow-sm p-7 sm:p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-3xl">
            ⚠️
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-black text-slate-900">
              משהו השתבש {scopeLabel}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              אירעה שגיאה בלתי צפויה בטעינת התצוגה. הנתונים שלך שמורים בבטחה — ניתן לרענן את הרכיב ולהמשיך לעבוד מיד.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleResetComponent}
              className="w-full sm:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white text-sm font-black rounded-xl shadow-xs transition cursor-pointer"
            >
              🔄 רענן רכיב
            </button>
            <button
              type="button"
              onClick={this.handleReloadPage}
              className="w-full sm:w-auto px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold rounded-xl transition cursor-pointer"
            >
              רענן דף מלא
            </button>
          </div>
          <div className="pt-1">
            <a
              href="/"
              className="text-xs font-bold text-slate-500 hover:text-blue-600 transition"
            >
              חזרה לדף הבית
            </a>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
