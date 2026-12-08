import { create } from "zustand";

export type ToastVariant = "default" | "warning" | "destructive";
export type ToastHighlightTarget = "oracle-connection";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  title: string;
  description?: string;
  details?: string;
  variant?: ToastVariant;
  duration?: number;
  fadeOutDuration?: number;
  action?: ToastAction;
  highlightTarget?: ToastHighlightTarget;
}

export interface ToastItem extends ToastInput {
  id: string;
  duration: number;
  fadeOutDuration: number;
  variant: ToastVariant;
}

interface ToastState {
  toasts: ToastItem[];
  showToast: (input: ToastInput) => string;
  dismissToast: (id: string) => void;
}

let nextToastId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  showToast: (input) => {
    const id = `toast-${nextToastId++}`;
    const toast: ToastItem = {
      ...input,
      id,
      duration: input.duration ?? 4500,
      fadeOutDuration: input.fadeOutDuration ?? 0,
      variant: input.variant ?? "default",
    };
    set((state) => ({ toasts: [...state.toasts, toast] }));
    return id;
  },
  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== id),
    }));
  },
}));
