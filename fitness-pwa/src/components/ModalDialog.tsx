import React, { useEffect, useRef } from 'react';

export interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  maxWidth?: string;
  padding?: string;
  dismissOnBackdrop?: boolean;
  children: React.ReactNode;
}

const supportsNativeClosedBy =
  typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

function isPointerOutsideDialog(dialog: HTMLDialogElement, clientX: number, clientY: number): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  );
}

/**
 * 基于浏览器原生顶层 <dialog> + showModal() 封装的统一模态弹窗基座：
 * - 零 z-index 层级冲突，支持多层弹窗自然堆叠
 * - 原生 Esc 关闭、焦点接管与关闭后焦点自动回退
 * - 使用 closedby="any" 并在不支持的浏览器（如部分 Safari）提供 pointerdown/up 坐标回退
 */
export function ModalDialog({
  isOpen,
  onClose,
  ariaLabelledBy,
  ariaLabel,
  maxWidth = '420px',
  padding = '20px',
  dismissOnBackdrop = true,
  children
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOutsideRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const handleCancel = (e: React.SyntheticEvent<HTMLDialogElement>) => {
    if (!dismissOnBackdrop) {
      e.preventDefault();
    }
  };

  const handleNativeClose = () => {
    if (isOpen) {
      onCloseRef.current();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (!dismissOnBackdrop || supportsNativeClosedBy) return;
    const dialog = dialogRef.current;
    if (!dialog || e.target !== dialog) {
      pointerDownOutsideRef.current = false;
      return;
    }
    pointerDownOutsideRef.current = isPointerOutsideDialog(dialog, e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (!dismissOnBackdrop || supportsNativeClosedBy) return;
    const startedOutside = pointerDownOutsideRef.current;
    pointerDownOutsideRef.current = false;
    const dialog = dialogRef.current;
    if (!startedOutside || !dialog || e.target !== dialog) return;
    if (isPointerOutsideDialog(dialog, e.clientX, e.clientY)) {
      dialog.close();
    }
  };

  const closedByAttr = { closedby: dismissOnBackdrop ? 'any' : 'none' } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabelledBy ? undefined : ariaLabel}
      onCancel={handleCancel}
      onClose={handleNativeClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      style={{ maxWidth }}
      {...closedByAttr}
    >
      {isOpen && (
        <div className="app-dialog-body" style={{ padding }}>
          {children}
        </div>
      )}
    </dialog>
  );
}
