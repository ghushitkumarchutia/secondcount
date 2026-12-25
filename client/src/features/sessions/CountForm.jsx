import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import Button from "../../components/Button.jsx";
import StatusMessage from "../../components/StatusMessage.jsx";
import { parseQuantity } from "../../validation.js";

function savedText(row) {
  return row.quantity === null ? "" : String(row.quantity);
}

function nextUncounted(rows, sku) {
  const index = rows.findIndex((row) => row.sku === sku);
  return (
    rows.slice(index + 1).find((row) => row.quantity === null) ??
    rows.find((row) => row.quantity === null)
  );
}

export default function CountForm({
  session,
  request,
  onSave,
  onVerify,
  onEdit,
}) {
  const { rows, progress, shelf } = session;
  const firstRow = rows.find((row) => row.quantity === null) ?? rows[0];
  const [selectedSku, setSelectedSku] = useState(firstRow.sku);
  const [draft, setDraft] = useState(() => savedText(firstRow));
  const [inputError, setInputError] = useState(null);
  const quantityInput = useRef(null);
  const reviewAction = useRef(null);
  const recoveryAction = useRef(null);
  const row = rows.find(({ sku }) => sku === selectedSku);
  const dirty = draft !== savedText(row);
  const allSaved = progress.counted === progress.total;
  const busy = request.step === "saving" || request.step === "checking";
  const conflict = request.step === "conflict";
  const unconfirmed = request.step === "unconfirmed";
  const locked = busy || conflict || unconfirmed;
  const quantityError =
    inputError ??
    request.error?.issues?.find(({ field }) => field === "quantity")?.message;

  useEffect(() => {
    if (busy) return;
    if (unconfirmed || conflict) {
      recoveryAction.current?.focus();
      return;
    }
    if (request.step === "editing") return;
    if (allSaved && !request.error) {
      reviewAction.current?.focus();
      return;
    }
    quantityInput.current?.focus();
    quantityInput.current?.select();
  }, [allSaved, busy, conflict, request, unconfirmed]);

  function chooseRow(nextRow) {
    setSelectedSku(nextRow.sku);
    setDraft(savedText(nextRow));
    setInputError(null);
    onEdit();
    requestAnimationFrame(() => {
      quantityInput.current?.focus();
      quantityInput.current?.select();
    });
  }

  function advanceAfterSave(updated) {
    if (!updated || updated.phase !== session.phase) return;
    const next =
      nextUncounted(updated.rows, selectedSku) ??
      updated.rows.find(({ sku }) => sku === selectedSku);
    setSelectedSku(next.sku);
    setDraft(savedText(next));
  }

  async function record() {
    const quantity = parseQuantity(draft);
    if (quantity === null) {
      setInputError("Enter 0 or a whole number up to 99999.");
      quantityInput.current.focus();
      return;
    }

    setInputError(null);
    advanceAfterSave(await onSave(selectedSku, quantity));
  }

  function submit(event) {
    event.preventDefault();
    if (!locked && (dirty || row.quantity === null)) record();
  }

  async function verify() {
    advanceAfterSave(await onVerify());
  }

  return (
    <>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h1 className='text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl'>
          First count
        </h1>
        <div className='inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800'>
          <svg
            aria-hidden='true'
            viewBox='0 0 24 24'
            className='size-4'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.8'
            strokeLinecap='round'
            strokeLinejoin='round'
          >
            <path d='m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M6.8 6.8A15 15 0 0 0 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5M10 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-2.2 3.1' />
          </svg>
          Blind count
        </div>
      </div>
      <section
        className='min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs'
        aria-label='Shelf count'
      >
        <div className='space-y-3 border-b border-slate-200 p-5 sm:px-8 sm:py-6'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <h2 className='min-w-0 text-lg font-semibold tracking-tight wrap-anywhere'>
              {shelf}
            </h2>
            <p
              role='status'
              className='text-sm font-medium whitespace-nowrap text-slate-600 tabular-nums'
            >
              {progress.counted} of {progress.total} counted
            </p>
          </div>
          <progress
            aria-label='Saved count progress'
            value={progress.counted}
            max={progress.total}
            className='block h-2 w-full overflow-hidden rounded-full bg-slate-200 accent-emerald-700 [&::-moz-progress-bar]:bg-emerald-700 [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-emerald-700'
          />
        </div>
        <form onSubmit={submit} noValidate className='space-y-6 p-5 sm:p-8'>
          <div>
            <div className='mb-2 flex flex-wrap items-baseline justify-between gap-1'>
              <label
                htmlFor='sku'
                className='text-sm font-semibold text-slate-800'
              >
                SKU
              </label>
              <span className='text-xs font-medium text-slate-600'>
                {row.quantity === null
                  ? "Uncounted"
                  : "Saved quantity " + row.quantity}
              </span>
            </div>
            <select
              id='sku'
              value={selectedSku}
              onChange={(event) =>
                chooseRow(rows.find(({ sku }) => sku === event.target.value))
              }
              disabled={locked || dirty}
              aria-describedby='sku-hint'
              className='min-h-14 w-full min-w-0 cursor-pointer rounded-lg border border-slate-300 bg-white px-3 font-mono text-lg font-semibold text-slate-950 shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-50 sm:text-xl'
            >
              {rows.map(({ sku, quantity }) => (
                <option key={sku} value={sku}>
                  {sku}
                  {quantity === null ? "" : " · Saved"}
                </option>
              ))}
            </select>
            <p id='sku-hint' className='mt-2 text-sm leading-5 text-slate-600'>
              {dirty
                ? "Save or discard the change before switching SKUs."
                : "Choose any SKU to check or correct its saved quantity."}
            </p>
          </div>
          <div>
            <label
              htmlFor='quantity'
              className='mb-2 block text-sm font-semibold text-slate-800'
            >
              Counted quantity
            </label>
            <input
              id='quantity'
              ref={quantityInput}
              type='text'
              inputMode='numeric'
              autoComplete='off'
              spellCheck={false}
              aria-invalid={Boolean(quantityError)}
              aria-describedby={
                quantityError ? "quantity-hint quantity-error" : "quantity-hint"
              }
              readOnly={locked}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setInputError(null);
                if (request.step !== "editing") onEdit();
              }}
              className='h-18 w-full min-w-0 rounded-lg border border-slate-300 px-4 text-3xl font-semibold tabular-nums shadow-xs focus:border-emerald-700 focus:outline-2 focus:outline-emerald-700/20 aria-invalid:border-red-600 read-only:bg-slate-50'
            />
            <p
              id='quantity-hint'
              className='mt-2 text-sm leading-5 text-slate-600'
            >
              Enter the units you see. Use 0 for an empty location.
            </p>
            {quantityError && (
              <StatusMessage id='quantity-error' tone='error'>
                {quantityError}
              </StatusMessage>
            )}
          </div>
          {request.error && (
            <div
              className={`space-y-3 rounded-lg border p-4 ${conflict ? "border-amber-200 bg-amber-50" : "border-red-200 bg-red-50"}`}
            >
              {conflict ? (
                <StatusMessage tone='warning' error={request.error}>
                  The session changed. Latest saved quantity for {row.sku} is{" "}
                  {row.quantity ?? "blank"}. Your draft is {draft}.
                </StatusMessage>
              ) : (
                <StatusMessage error={request.error}>
                  {unconfirmed
                    ? "Save unconfirmed. Check saved quantities before trying again. "
                    : ""}
                  {request.error.message}
                </StatusMessage>
              )}
              {unconfirmed && (
                <Button
                  ref={recoveryAction}
                  variant='secondary'
                  onClick={verify}
                >
                  Retry read
                </Button>
              )}
            </div>
          )}
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div className='min-w-0 text-sm'>
              {request.step === "saving" && (
                <StatusMessage>Saving {selectedSku}…</StatusMessage>
              )}
              {request.step === "checking" && (
                <StatusMessage>Checking your saved quantity…</StatusMessage>
              )}
              {request.step === "saved" && (
                <StatusMessage tone='success'>
                  {request.sku} saved.
                </StatusMessage>
              )}
              {request.step === "recorded" && (
                <StatusMessage tone='success'>
                  {request.sku} was already recorded.
                </StatusMessage>
              )}
              {dirty && !busy && !unconfirmed && (
                <Button variant='secondary' onClick={() => chooseRow(row)}>
                  Discard changes
                </Button>
              )}
            </div>
            {conflict ? (
              <Button
                ref={recoveryAction}
                onClick={record}
                className='w-full sm:w-auto'
              >
                Apply my draft
              </Button>
            ) : (
              <Button
                type='submit'
                disabled={locked || (!dirty && row.quantity !== null)}
                className='w-full sm:w-auto'
              >
                {request.step === "saving"
                  ? "Saving…"
                  : request.step === "retry"
                    ? "Retry save"
                    : "Save and next"}
                <span aria-hidden='true'>→</span>
              </Button>
            )}
          </div>
        </form>
        {allSaved && !dirty && !locked && (
          <div className='flex flex-wrap items-center justify-between gap-4 border-t border-emerald-200 bg-emerald-50 p-5 sm:px-8'>
            <StatusMessage tone='success'>
              All quantities saved. You can still correct an entry.
            </StatusMessage>
            <Link
              ref={reviewAction}
              to='/'
              className='inline-flex min-h-11 items-center rounded-md px-1 text-sm font-semibold text-emerald-900 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-emerald-700'
            >
              Return to preparation
            </Link>
          </div>
        )}
      </section>
    </>
  );
}
