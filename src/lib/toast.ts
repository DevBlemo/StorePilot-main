import { toast as sonner, type ExternalToast } from "sonner";

/**
 * App-wide toast API. Import from here, not from "sonner", so every message
 * goes through the same defaults (see components/ui/sonner.tsx for the look).
 *
 *   toast.success("Sale recorded", { description: "Receipt #1042" })
 *   toast.error("Couldn't save the product", { description: res.error })
 *   toast.warning(...) / toast.info(...) / toast.loading(...) / toast.promise(...)
 *
 * Errors stay on screen longer than successes: they usually need reading,
 * and a cashier may be looking at the customer rather than the screen.
 */
const ERROR_DURATION = 8000;

export const toast = Object.assign(
  (message: Parameters<typeof sonner>[0], data?: ExternalToast) =>
    sonner(message, data),
  {
    success: sonner.success,
    info: sonner.info,
    warning: (message: Parameters<typeof sonner.warning>[0], data?: ExternalToast) =>
      sonner.warning(message, { duration: ERROR_DURATION, ...data }),
    error: (message: Parameters<typeof sonner.error>[0], data?: ExternalToast) =>
      sonner.error(message, { duration: ERROR_DURATION, ...data }),
    loading: sonner.loading,
    promise: sonner.promise,
    dismiss: sonner.dismiss,
  }
);
