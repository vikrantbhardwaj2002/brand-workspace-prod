// App-wide toast messages. Call from anywhere (React or plain JS):
//   toastSuccess("Campaign saved.")
//   toastError(error, "Campaign could not be saved.")   // uses error.message when there is one
// <Toaster /> (mounted once in App.jsx) listens for this event and shows them:
// green for success, red for failure.

export const TOAST_EVENT = "app:toast";

export function showToast(message, type = "success") {
  if (!message) return;
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { message: String(message), type } }));
}

export const toastSuccess = (message) => showToast(message, "success");

export const toastError = (error, fallback = "Something went wrong. Please try again.") =>
  showToast(error instanceof Error && error.message ? error.message : fallback, "error");
