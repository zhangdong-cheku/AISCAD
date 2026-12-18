import React from 'react';
import { createRoot } from 'react-dom/client';
import { CadStudio } from './cad/CadStudio';
import { triggerEmergencyAutosave } from './cad/crashGuard';
import {
  getWebView2Bridge,
  isInProcDesktopHost,
  reportFrontendCrashLog,
  resolveHostApiUrl,
  sendWatchdogHeartbeat,
  streamHostAiViaWebMessage,
  VIRTUAL_APP_ORIGIN,
} from './cad/desktopHost';
import './index.css';

// Route `/api/*` calls directly over WebView2's in-process virtual host & WebMessage stream bridge (zero HTTP ports)
(function installInProcTransportAndWatchdog() {
  if (typeof window === 'undefined') return;
  if (isInProcDesktopHost() && typeof window.fetch === 'function') {
    const rawFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      try {
        const urlStr =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;

        let apiPath = '';
        if (urlStr.startsWith('/api/')) {
          apiPath = urlStr;
        } else if (urlStr.startsWith(`${VIRTUAL_APP_ORIGIN}/api/`)) {
          apiPath = urlStr.slice(VIRTUAL_APP_ORIGIN.length);
        }

        if (apiPath) {
          if (
            getWebView2Bridge() &&
            (apiPath.startsWith('/api/ai/chat') || apiPath.startsWith('/api/ai/remote-chat'))
          ) {
            const bodyStr = typeof init?.body === 'string' ? init.body : '{}';
            return streamHostAiViaWebMessage(apiPath, bodyStr, init?.signal);
          }
          const mapped = resolveHostApiUrl(apiPath);
          const mergedHeaders = new Headers(
            init?.headers ?? (input instanceof Request ? input.headers : undefined)
          );
          if (!mergedHeaders.has('X-AISCAD-Client')) {
            mergedHeaders.set('X-AISCAD-Client', '1');
          }
          const nextInit: RequestInit = { ...init, headers: mergedHeaders };
          if (typeof input === 'string' || input instanceof URL) {
            return rawFetch(mapped, nextInit);
          }
          return rawFetch(new Request(mapped, input), nextInit);
        }
      } catch {
        // fall through
      }
      return rawFetch(input, init);
    };
  }

  // Global unhandled error & promise rejection logging
  window.addEventListener('error', (ev) => {
    reportFrontendCrashLog(`WindowError: ${ev.message} (${ev.filename}:${ev.lineno})`);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason instanceof Error ? ev.reason.stack || ev.reason.message : String(ev.reason);
    reportFrontendCrashLog(`UnhandledRejection: ${reason}`);
  });

  // Frontend heartbeat every 5s so desktop host can detect main-thread freezes (>30s) and offer 1-click recovery
  if (isInProcDesktopHost()) {
    void sendWatchdogHeartbeat();
    window.setInterval(() => {
      void sendWatchdogHeartbeat();
    }, 5000);
  }
})();

interface CrashBoundaryState {
  hasError: boolean;
  errorText: string;
  savedBackup: boolean;
}

class StudioCrashBoundary extends React.Component<
  { children: React.ReactNode },
  CrashBoundaryState
> {
  state: CrashBoundaryState = {
    hasError: false,
    errorText: '',
    savedBackup: false,
  };

  static getDerivedStateFromError(error: unknown): Partial<CrashBoundaryState> {
    return {
      hasError: true,
      errorText: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    const savedBackup = triggerEmergencyAutosave();
    this.setState({ savedBackup });
    const stack = error instanceof Error ? error.stack || error.message : String(error);
    reportFrontendCrashLog(`ReactBoundaryCaught: ${stack}\nComponentStack: ${info.componentStack || ''}`);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleSoftRetry = () => {
    this.setState({ hasError: false, errorText: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#ecebe3',
            color: '#1f2428',
            fontFamily: '"Microsoft YaHei UI", sans-serif',
            padding: '24px',
          }}
        >
          <div
            style={{
              maxWidth: '520px',
              width: '100%',
              background: '#fafaf6',
              border: '1px solid #c5c3b6',
              borderRadius: '10px',
              padding: '24px',
              boxShadow: '0 10px 28px rgba(0,0,0,0.08)',
            }}
          >
            <h2 style={{ margin: '0 0 10px 0', fontSize: '17px', fontWeight: 700, color: '#8a4b00' }}>
              AISCAD 捕获到界面异常，已拦截白屏崩溃
            </h2>
            <p style={{ margin: '0 0 12px 0', fontSize: '13px', lineHeight: 1.6, color: '#3b424a' }}>
              {this.state.savedBackup
                ? '系统已在异常瞬间自动写入临时备份文件，点击下方按钮重新加载后将自动恢复您的进度与原文件保存路径。'
                : '您的临时自动保存数据不受影响，点击下方按钮即可重新加载并继续编辑。'}
            </p>
            {this.state.errorText && (
              <pre
                style={{
                  margin: '0 0 16px 0',
                  padding: '10px',
                  background: '#f2f1e8',
                  border: '1px solid #d5d3c5',
                  borderRadius: '6px',
                  fontSize: '11px',
                  color: '#5a626a',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: '120px',
                  overflow: 'auto',
                }}
              >
                {this.state.errorText}
              </pre>
            )}
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={this.handleReload}
                style={{
                  padding: '8px 16px',
                  background: '#c98a00',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                一键恢复工作台（自动加载备份）
              </button>
              <button
                type="button"
                onClick={this.handleSoftRetry}
                style={{
                  padding: '8px 14px',
                  background: '#ffffff',
                  color: '#1f2428',
                  border: '1px solid #c5c3b6',
                  borderRadius: '6px',
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                尝试原地恢复
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StudioCrashBoundary>
    <CadStudio />
  </StudioCrashBoundary>
);
