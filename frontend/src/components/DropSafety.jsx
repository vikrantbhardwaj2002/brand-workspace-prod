import React from "react";

export function ChangesRequestedHint({ sendsBackTo }) {
  return (
    <p className="m-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] text-amber-800 sm:col-span-2">
      Only need some changes? Choose <b>Changes Requested</b> instead and write what to change in the comment.
      It goes back to {sendsBackTo} with your remarks.
    </p>
  );
}

export function ConfirmDropDialog({ itemName, onConfirm, onCancel }) {
  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-950/40 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-label={`Drop this ${itemName}?`}
      onMouseDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="w-[min(380px,100%)] rounded-[12px] border border-slate-200 bg-white p-5 shadow-[0_24px_80px_rgba(12,22,45,0.3)]">
        <h3 className="m-0 text-[13px] font-extrabold text-slate-800">Drop this {itemName}?</h3>
        <p className="mt-2 mb-0 text-[11px] text-slate-600">
          Are you sure you want to drop this {itemName}? Only the influencer lead or admin can revive it later.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            className="h-[32px] rounded-lg border border-slate-200 bg-white px-4 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
          >
            No
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-[32px] rounded-lg border border-rose-200 bg-rose-50 px-4 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
          >
            Yes, drop it
          </button>
        </div>
      </div>
    </div>
  );
}
