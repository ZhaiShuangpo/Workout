import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ModalDialog } from './ModalDialog';

type ToastTone = 'success' | 'error' | 'info';

interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  secondaryText?: string;
  cancelText?: string;
  danger?: boolean;
}

export type ConfirmResult = 'confirm' | 'secondary' | 'cancel';

interface PromptOptions {
  title: string;
  placeholder?: string;
  defaultValue?: string;
  confirmText?: string;
}

interface FeedbackContextValue {
  toast: (message: string, tone?: ToastTone) => void;
  confirmDialog: (options: ConfirmOptions) => Promise<ConfirmResult>;
  promptDialog: (options: PromptOptions) => Promise<string | null>;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used within FeedbackProvider');
  return ctx;
}

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toastState, setToastState] = useState<{ message: string; tone: ToastTone; id: number } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastElRef = useRef<HTMLDivElement>(null);

  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (res: ConfirmResult) => void;
  } | null>(null);

  const [promptState, setPromptState] = useState<{
    options: PromptOptions;
    value: string;
    resolve: (res: string | null) => void;
  } | null>(null);

  const toast = useCallback((message: string, tone: ToastTone = 'success') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToastState({ message, tone, id: Date.now() });
    toastTimerRef.current = window.setTimeout(() => setToastState(null), 2200);
  }, []);

  // 利用原生 popover="manual" 将 Toast 提升至浏览器 Top Layer 最顶层，避免被打开中的 <dialog> 遮挡
  useEffect(() => {
    const el = toastElRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el || typeof el.showPopover !== 'function') return;

    if (toastState) {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover?.();
        }
        el.showPopover();
      } catch {
        // 忽略不支持或状态切换瞬时异常，回退普通 fixed 渲染
      }
    } else {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover?.();
        }
      } catch {
        // ignore
      }
    }
  }, [toastState]);

  const confirmDialog = useCallback((options: ConfirmOptions) => {
    return new Promise<ConfirmResult>(resolve => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const promptDialog = useCallback((options: PromptOptions) => {
    return new Promise<string | null>(resolve => {
      setPromptState({ options, value: options.defaultValue || '', resolve });
    });
  }, []);

  const closeConfirm = (result: ConfirmResult) => {
    if (!confirmState) return;
    const { resolve } = confirmState;
    setConfirmState(null);
    resolve(result);
  };

  const closePrompt = (result: string | null) => {
    if (!promptState) return;
    const { resolve } = promptState;
    setPromptState(null);
    resolve(result);
  };

  const popoverAttr = { popover: 'manual' } as Record<string, string>;

  return (
    <FeedbackContext.Provider value={{ toast, confirmDialog, promptDialog }}>
      {children}

      {toastState && (
        <div
          ref={toastElRef}
          role="status"
          className="app-toast"
          {...popoverAttr}
          style={{
            backgroundColor:
              toastState.tone === 'error'
                ? '#dc2626'
                : toastState.tone === 'info'
                  ? '#2563eb'
                  : '#059669'
          }}
        >
          {toastState.message}
        </div>
      )}

      <ModalDialog
        isOpen={Boolean(confirmState)}
        onClose={() => closeConfirm('cancel')}
        ariaLabelledBy="confirm-dialog-title"
        maxWidth="340px"
        padding="20px"
      >
        {confirmState && (
          <div>
            <h3 id="confirm-dialog-title" style={{ margin: '0 0 8px 0', fontSize: '16px' }}>
              {confirmState.options.title}
            </h3>
            <p style={{ margin: '0 0 18px 0', fontSize: '13px', lineHeight: 1.5, opacity: 0.85 }}>
              {confirmState.options.message}
            </p>
            <div style={{ display: 'flex', flexDirection: confirmState.options.secondaryText ? 'column' : 'row', gap: '8px' }}>
              {confirmState.options.secondaryText ? (
                <>
                  <button
                    type="button"
                    onClick={() => closeConfirm('confirm')}
                    style={{
                      width: '100%',
                      padding: '10px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: confirmState.options.danger ? 'var(--danger-color)' : 'var(--primary-color)',
                      color: '#fff',
                      fontWeight: 'bold',
                      fontSize: '14px',
                      cursor: 'pointer'
                    }}
                  >
                    {confirmState.options.confirmText || '确认'}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeConfirm('secondary')}
                    style={{
                      width: '100%',
                      padding: '9px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--bg-color)',
                      color: 'var(--text-color)',
                      fontSize: '13px',
                      cursor: 'pointer'
                    }}
                  >
                    {confirmState.options.secondaryText}
                  </button>
                  <button
                    type="button"
                    autoFocus={Boolean(confirmState.options.danger)}
                    onClick={() => closeConfirm('cancel')}
                    style={{
                      width: '100%',
                      padding: '8px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: 'var(--text-color)',
                      opacity: 0.7,
                      fontSize: '13px',
                      cursor: 'pointer'
                    }}
                  >
                    {confirmState.options.cancelText || '取消'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    autoFocus={Boolean(confirmState.options.danger)}
                    onClick={() => closeConfirm('cancel')}
                    style={{
                      flex: 1,
                      padding: '10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      cursor: 'pointer'
                    }}
                  >
                    {confirmState.options.cancelText || '取消'}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeConfirm('confirm')}
                    style={{
                      flex: 1,
                      padding: '10px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: confirmState.options.danger ? 'var(--danger-color)' : 'var(--primary-color)',
                      color: '#fff',
                      fontWeight: 'bold',
                      fontSize: '14px',
                      cursor: 'pointer'
                    }}
                  >
                    {confirmState.options.confirmText || '确认'}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        isOpen={Boolean(promptState)}
        onClose={() => closePrompt(null)}
        ariaLabelledBy="prompt-dialog-title"
        maxWidth="340px"
        padding="20px"
      >
        {promptState && (
          <form
            onSubmit={e => {
              e.preventDefault();
              closePrompt(promptState.value);
            }}
          >
            <h3 id="prompt-dialog-title" style={{ margin: '0 0 10px 0', fontSize: '16px' }}>
              {promptState.options.title}
            </h3>
            <input
              type="text"
              autoFocus
              placeholder={promptState.options.placeholder}
              value={promptState.value}
              onChange={e => setPromptState(prev => (prev ? { ...prev, value: e.target.value } : null))}
              onKeyDown={e => {
                if ((e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) && e.key === 'Enter') {
                  e.preventDefault();
                }
              }}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-color)',
                color: 'var(--text-color)',
                fontSize: '14px',
                marginBottom: '16px',
                outline: 'none'
              }}
            />
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => closePrompt(null)}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'transparent',
                  color: 'var(--text-color)',
                  fontSize: '14px',
                  cursor: 'pointer'
                }}
              >
                取消
              </button>
              <button
                type="submit"
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'var(--primary-color)',
                  color: '#fff',
                  fontWeight: 'bold',
                  fontSize: '14px',
                  cursor: 'pointer'
                }}
              >
                {promptState.options.confirmText || '保存'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </FeedbackContext.Provider>
  );
}
