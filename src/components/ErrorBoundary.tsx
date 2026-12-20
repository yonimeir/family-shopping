import React from 'react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Uncaught app error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleClearCacheReload = () => {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('fs:cached_state_')) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        localStorage.removeItem(key);
      }
    } catch {
      /* ignore storage errors */
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        dir="rtl"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: 'var(--bg-app)',
          color: 'var(--text-main)',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '360px',
            background: 'var(--surface-card)',
            border: '1px solid var(--border-hairline)',
            borderRadius: '18px',
            padding: '24px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <h1
            style={{
              margin: 0,
              fontSize: '20px',
              fontWeight: 800,
              fontFamily: 'var(--font-headline)',
            }}
          >
            אופס, משהו השתבש בטעינה
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: '14px',
              lineHeight: 1.5,
              color: 'var(--text-muted)',
            }}
          >
            הרשימה המשפחתית שמורה בענן. אפשר לטעון מחדש כדי להמשיך כרגיל.
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              marginTop: '6px',
              height: '46px',
              borderRadius: '14px',
              background: 'var(--brand-emerald)',
              color: 'var(--text-on-brand)',
              fontWeight: 700,
              fontSize: '15px',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            טען מחדש
          </button>
          <button
            type="button"
            onClick={this.handleClearCacheReload}
            style={{
              height: '42px',
              borderRadius: '12px',
              background: 'transparent',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontSize: '13.5px',
              border: '1px solid var(--border-hairline)',
              cursor: 'pointer',
            }}
          >
            רענון מלא (ניקוי מטמון)
          </button>
        </div>
      </div>
    );
  }
}
