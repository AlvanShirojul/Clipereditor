import { CheckCircle2, Info, TriangleAlert, X, XCircle } from 'lucide-react';
import { useEditor } from '../store/editor';

const icons = {
  success: CheckCircle2,
  error: XCircle,
  warn: TriangleAlert,
  info: Info,
};

export function Toaster() {
  const toasts = useEditor((state) => state.toasts);
  const dismiss = useEditor((state) => state.dismissToast);
  return (
    <div className="toaster">
      {toasts.map((toast) => {
        const Icon = icons[toast.tone];
        return (
          <div key={toast.id} className={`toast toast-${toast.tone}`}>
            <Icon size={16} />
            <span>{toast.message}</span>
            <button type="button" onClick={() => dismiss(toast.id)} aria-label="Tutup">
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
