import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  createSession,
  getSession,
  listSessions,
  needsVerification,
} from "../../api.js";
import Button from "../../components/Button.jsx";
import StatusMessage from "../../components/StatusMessage.jsx";
import { isSessionId, normalizeShelf, parseSheet } from "../../validation.js";
import { sampleSheet } from "./sampleSheet.js";

const pendingKey = "secondcount.pendingId";
const fieldStyle =
  "block w-full rounded-lg border border-slate-300 bg-white px-3.5 text-base text-slate-900 shadow-xs placeholder:text-slate-500 focus:border-emerald-700 focus:outline-2 focus:outline-emerald-700/20 aria-invalid:border-red-600 disabled:bg-slate-50 disabled:text-slate-600";
const snapshotTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const phaseLabels = {
  first_count: "First count",
  recount: "Recount",
  complete: "Complete",
};

function readPendingId() {
  try {
    const id = sessionStorage.getItem(pendingKey);
    return isSessionId(id) ? id : null;
  } catch {
    return null;
  }
}

function storePendingId(id) {
  try {
    if (id) {
      sessionStorage.setItem(pendingKey, id);
    } else {
      sessionStorage.removeItem(pendingKey);
    }
    return true;
  } catch {
    return false;
  }
}

function SheetPreview({ rows, issues }) {
  if (rows.length === 0) {
    return null;
  }

  return (
    <section className='space-y-2' aria-labelledby='preview-heading'>
      <div className='flex items-center justify-between gap-3'>
        <h3
          id='preview-heading'
          className='text-sm font-semibold text-slate-800'
        >
          Sheet preview
        </h3>
        {issues.length === 0 && (
          <span className='inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800'>
            <svg
              aria-hidden='true'
              className='size-4'
              viewBox='0 0 20 20'
              fill='none'
              stroke='currentColor'
              strokeWidth='2'
            >
              <path
                d='m4 10 4 4 8-8'
                strokeLinecap='round'
                strokeLinejoin='round'
              />
            </svg>
            {rows.length} {rows.length === 1 ? "row" : "rows"} ready
          </span>
        )}
      </div>
      <div className='max-h-64 overflow-auto rounded-lg border border-slate-200'>
        <table className='w-full table-fixed text-left text-sm tabular-nums'>
          <caption className='sr-only'>
            Stock sheet rows in counting order
          </caption>
          <thead className='sticky top-0 bg-slate-100 text-xs text-slate-600'>
            <tr>
              <th scope='col' className='w-12 py-2 text-center font-medium'>
                Row
              </th>
              <th scope='col' className='px-2 py-2 font-medium'>
                SKU
              </th>
              <th scope='col' className='w-24 py-2 pr-3 text-right font-medium'>
                Expected
              </th>
            </tr>
          </thead>
          <tbody className='divide-y divide-slate-200'>
            {rows.map(({ sku, expected }, index) => {
              const number = index + 1;
              const problems = issues.filter((issue) => issue.row === number);
              return (
                <tr
                  key={number}
                  className={
                    problems.length
                      ? "bg-red-50 text-red-800"
                      : "text-slate-800"
                  }
                >
                  <th
                    scope='row'
                    className='py-2 text-center text-xs font-medium'
                  >
                    {number}
                  </th>
                  <td className='px-2 py-2'>
                    <span className='font-mono font-medium wrap-anywhere'>
                      {sku ?? "—"}
                    </span>
                    {problems.map(({ message }) => (
                      <span key={message} className='block text-xs leading-5'>
                        {message}
                      </span>
                    ))}
                  </td>
                  <td className='py-2 pr-3 text-right'>{expected ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RecentSessions() {
  const [recent, setRecent] = useState({ loading: true });
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    listSessions(signal)
      .then((sessions) => {
        if (!signal.aborted) setRecent({ sessions });
      })
      .catch((error) => {
        if (!signal.aborted) setRecent({ error });
      });
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setRecent({ loading: true });
    setRefresh((value) => value + 1);
  }

  return (
    <section
      className='min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs'
      aria-labelledby='recent-heading'
    >
      <div className='flex min-h-18 items-center justify-between gap-3 border-b border-slate-200 px-5 sm:px-7'>
        <div className='flex items-center gap-2.5'>
          <svg
            aria-hidden='true'
            viewBox='0 0 24 24'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.8'
            className='size-5 text-emerald-700'
            strokeLinecap='round'
            strokeLinejoin='round'
          >
            <path d='M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2' />
          </svg>
          <h2
            id='recent-heading'
            className='text-lg font-semibold tracking-tight'
          >
            Recent sessions
          </h2>
        </div>
        <button
          type='button'
          aria-label='Refresh recent sessions'
          title='Refresh recent sessions'
          disabled={recent.loading}
          onClick={reload}
          className='-mr-2.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-emerald-700'
        >
          <svg
            aria-hidden='true'
            viewBox='0 0 24 24'
            className={`size-4.5 ${recent.loading ? "motion-safe:animate-spin" : ""}`}
            fill='none'
            stroke='currentColor'
            strokeWidth='1.9'
            strokeLinecap='round'
            strokeLinejoin='round'
          >
            <path d='M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6' />
          </svg>
        </button>
      </div>
      {recent.loading && (
        <div className='p-6'>
          <StatusMessage>Loading recent sessions…</StatusMessage>
        </div>
      )}
      {recent.error && (
        <div className='space-y-4 p-6'>
          <StatusMessage error={recent.error}>
            Could not load recent sessions. {recent.error.message}
          </StatusMessage>
          <Button variant='secondary' onClick={reload}>
            Retry list
          </Button>
        </div>
      )}
      {recent.sessions?.length === 0 && (
        <div className='flex flex-col items-center px-6 py-11 text-center'>
          <svg
            aria-hidden='true'
            viewBox='0 0 80 72'
            className='mb-4 w-20'
            fill='none'
            strokeLinejoin='round'
            strokeLinecap='round'
          >
            <circle cx='40' cy='36' r='35' className='fill-emerald-50' />
            <g strokeWidth='1.8' className='stroke-emerald-700'>
              <path d='M21 29h38v24H21z' fill='white' />
              <path d='m21 29 8-10h22l8 10H21Z' className='fill-emerald-100' />
              <path
                d='m37 19-2 10v9l5-2 5 2v-9l-2-10Z'
                className='fill-emerald-200'
              />
              <path d='M27 46h8m-8 3h5' />
            </g>
          </svg>
          <p className='font-semibold text-slate-800'>No sessions yet</p>
          <p className='mt-1.5 max-w-60 text-sm leading-6 text-slate-600'>
            Your most recent counts will appear here once you start.
          </p>
        </div>
      )}
      {recent.sessions?.length > 0 && (
        <ul className='max-h-128 divide-y divide-slate-200 overflow-y-auto rounded-b-2xl'>
          {recent.sessions.map(({ id, shelf, phase, createdAt }) => (
            <li
              key={id}
              className='flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 py-4 sm:px-7'
            >
              <div className='min-w-0 flex-1 basis-36'>
                <p className='text-sm font-semibold text-slate-900 wrap-anywhere'>
                  {shelf}
                </p>
                <time
                  dateTime={createdAt}
                  className='mt-1 block text-xs leading-5 text-slate-600'
                >
                  {snapshotTime.format(new Date(createdAt))}
                </time>
                <p className='mt-1 text-xs font-medium text-slate-600'>
                  {phaseLabels[phase]}
                </p>
              </div>
              {phase === "first_count" && (
                <Link
                  to={`/sessions/${id}`}
                  aria-label={`Resume ${shelf}`}
                  className='inline-flex min-h-11 items-center gap-1.5 rounded-md px-1.5 text-sm font-semibold text-emerald-800 hover:underline focus-visible:outline-2 focus-visible:outline-emerald-700'
                >
                  Resume <span aria-hidden='true'>→</span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function PreparePage() {
  const navigate = useNavigate();
  const [shelf, setShelf] = useState("");
  const [text, setText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [initialId] = useState(readPendingId);
  const [creation, setCreation] = useState({
    step: initialId ? "checking" : "editing",
  });
  const [storageBlocked, setStorageBlocked] = useState(false);
  const activeRequest = useRef(null);
  const shelfInput = useRef(null);
  const sheetInput = useRef(null);

  const preview = parseSheet(text);
  const label = normalizeShelf(shelf);
  const serverIssues = creation.error?.issues ?? [];
  const shelfError =
    serverIssues.find(({ field }) => field === "shelf")?.message ??
    (label === null && submitted
      ? "Enter a shelf label of 1–80 characters without control characters."
      : null);
  const issues = [
    ...(submitted || text !== "" ? preview.issues : []),
    ...serverIssues.filter(({ field }) => field !== "shelf"),
  ];
  const firstIssue = issues[0];
  const editable = creation.step === "editing" || creation.step === "missing";
  const busy = creation.step === "sending" || creation.step === "checking";

  const openSession = useCallback(
    (id) => {
      storePendingId(null);
      setShelf("");
      setText("");
      navigate(`/sessions/${id}`, { replace: true });
    },
    [navigate],
  );

  const checkPending = useCallback(
    async (id, payload) => {
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;
      setCreation({ step: "checking" });
      try {
        const session = await getSession(id, controller.signal);
        if (!controller.signal.aborted) openSession(session.id);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error.code === "SESSION_NOT_FOUND") {
          setCreation({ step: payload ? "retry" : "missing", id, payload });
        } else {
          setCreation({ step: "unconfirmed", error, id, payload });
        }
      } finally {
        if (activeRequest.current === controller) activeRequest.current = null;
      }
    },
    [openSession],
  );

  useEffect(() => {
    if (initialId) checkPending(initialId);
    return () => activeRequest.current?.abort();
  }, [initialId, checkPending]);

  async function submitSheet(payload) {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setStorageBlocked(!storePendingId(payload.id));
    setCreation({ step: "sending" });
    try {
      const session = await createSession(payload, controller.signal);
      if (!controller.signal.aborted) openSession(session.id);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.code === "CREATE_ID_REUSED") {
        setCreation({ step: "collision", error, payload });
      } else if (needsVerification(error)) {
        await checkPending(payload.id, payload);
      } else {
        storePendingId(null);
        setCreation({ step: "editing", error });
        const field = error.issues.find((issue) => issue.field === "shelf")
          ? shelfInput
          : sheetInput;
        requestAnimationFrame(() => field.current?.focus());
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }

  function startCount(event) {
    event.preventDefault();
    if (!editable || activeRequest.current) return;
    setSubmitted(true);
    if (label === null || preview.issues.length > 0) {
      const field = label === null ? shelfInput : sheetInput;
      field.current.focus();
      return;
    }
    submitSheet({
      id: creation.id ?? crypto.randomUUID(),
      shelf: label,
      rows: preview.rows,
    });
  }

  function loadSample() {
    setShelf(sampleSheet.shelf);
    setText(sampleSheet.text);
    setSubmitted(false);
    setCreation({ step: "editing", id: creation.id });
  }

  function clearServerError() {
    if (creation.error) setCreation({ step: "editing", id: creation.id });
  }

  return (
    <>
      <h1 className='text-3xl font-bold tracking-tight text-slate-950 sm:text-[2.125rem]'>
        Prepare a count
      </h1>
      <p className='mt-2 text-base leading-6 text-slate-600'>
        Count one shelf at a time. Pause stock movements until counting is
        complete.
      </p>
      <div className='mt-7 grid items-start gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]'>
        <form
          onSubmit={startCount}
          noValidate
          aria-labelledby='sheet-heading'
          aria-busy={busy}
          className='min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs'
        >
          <div className='flex min-h-18 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3 sm:px-7'>
            <div className='flex items-center gap-2.5'>
              <svg
                aria-hidden='true'
                viewBox='0 0 24 24'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.8'
                className='size-5 text-emerald-700'
                strokeLinejoin='round'
              >
                <rect x='3' y='4' width='18' height='16' rx='2' />
                <path d='M3 10h18M3 15h18M10 10v10' />
              </svg>
              <h2
                id='sheet-heading'
                className='text-lg font-semibold tracking-tight'
              >
                Stock sheet
              </h2>
            </div>
            <Button
              variant='secondary'
              onClick={loadSample}
              disabled={!editable}
              className='px-3'
            >
              <svg
                aria-hidden='true'
                viewBox='0 0 24 24'
                className='hidden size-4 sm:block'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.8'
                strokeLinecap='round'
                strokeLinejoin='round'
              >
                <path d='M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Zm0 0v6h6M9 13h6m-6 4h4' />
              </svg>
              Load sample
            </Button>
          </div>
          <div className='space-y-5 p-5 sm:p-7'>
            <div>
              <label
                htmlFor='shelf'
                className='mb-2 block text-sm font-semibold'
              >
                Shelf label
              </label>
              <input
                id='shelf'
                ref={shelfInput}
                type='text'
                autoComplete='off'
                placeholder='e.g. Stationery shelf A'
                value={shelf}
                onChange={(event) => {
                  setShelf(event.target.value);
                  clearServerError();
                }}
                disabled={!editable}
                aria-invalid={Boolean(shelfError)}
                aria-describedby={shelfError ? "shelf-error" : undefined}
                className={`${fieldStyle} h-12`}
              />
              {shelfError && (
                <StatusMessage id='shelf-error' tone='error'>
                  {shelfError}
                </StatusMessage>
              )}
            </div>
            <div>
              <div className='mb-1 flex flex-wrap items-baseline justify-between gap-x-3'>
                <label htmlFor='stock-rows' className='text-sm font-semibold'>
                  Stock rows
                </label>
                <span className='text-xs font-medium tabular-nums text-slate-500'>
                  1–50 rows
                </span>
              </div>
              <p
                id='rows-hint'
                className='mb-3 text-sm leading-5 text-slate-600'
              >
                Paste two columns from your spreadsheet, SKU and expected
                quantity. Omit the header.
              </p>
              <textarea
                id='stock-rows'
                ref={sheetInput}
                value={text}
                rows={5}
                wrap='off'
                autoComplete='off'
                autoCapitalize='off'
                spellCheck={false}
                disabled={!editable}
                aria-invalid={Boolean(firstIssue)}
                aria-describedby={
                  firstIssue ? "rows-hint rows-error" : "rows-hint"
                }
                placeholder={"PEN-BLUE\t12\nPEN-BLACK\t8\nPAD-A5\t6"}
                onChange={(event) => {
                  setText(event.target.value);
                  clearServerError();
                }}
                className={`${fieldStyle} min-h-39 resize-y bg-slate-50/60 py-3 font-mono text-sm leading-6 tab-14`}
              />
              {firstIssue && (
                <div className='mt-2'>
                  <StatusMessage tone='error' id='rows-error'>
                    {firstIssue.row && `Row ${firstIssue.row} · `}
                    {firstIssue.message}
                  </StatusMessage>
                </div>
              )}
            </div>
            <SheetPreview rows={preview.rows} issues={issues} />
            {storageBlocked && (
              <StatusMessage tone='warning'>
                Session storage is unavailable. Use recent sessions to recover
                after a reload.
              </StatusMessage>
            )}
            {creation.step === "checking" && (
              <StatusMessage>Checking for your saved session…</StatusMessage>
            )}
            {creation.step === "missing" && (
              <StatusMessage tone='warning'>
                The earlier submission could not be found. Enter the same sheet
                to reuse its ID.
              </StatusMessage>
            )}
            {creation.error && <StatusMessage error={creation.error} />}
            {creation.step === "unconfirmed" && (
              <Button
                variant='secondary'
                onClick={() => checkPending(creation.id, creation.payload)}
              >
                Retry lookup
              </Button>
            )}
            {creation.step === "retry" && (
              <div className='space-y-3'>
                <StatusMessage tone='warning'>
                  The sheet was not found. Retry with the same ID and stock
                  rows.
                </StatusMessage>
                <Button onClick={() => submitSheet(creation.payload)}>
                  Retry submission
                </Button>
              </div>
            )}
            {creation.step === "collision" && (
              <div className='flex flex-wrap gap-3'>
                <Button
                  variant='secondary'
                  onClick={() => openSession(creation.payload.id)}
                >
                  Open existing session
                </Button>
                <Button
                  onClick={() =>
                    submitSheet({
                      ...creation.payload,
                      id: crypto.randomUUID(),
                    })
                  }
                >
                  Start a new submission
                </Button>
              </div>
            )}
          </div>
          <div className='flex flex-col gap-4 border-t border-slate-200 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7'>
            <p className='flex items-center gap-2.5 text-sm leading-5 text-slate-600'>
              <svg
                aria-hidden='true'
                viewBox='0 0 24 24'
                className='size-4.5 shrink-0'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.7'
                strokeLinecap='round'
                strokeLinejoin='round'
              >
                <path d='m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M6.8 6.8A15 15 0 0 0 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5M10 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-2.2 3.1' />
              </svg>
              Expected quantities stay hidden while counting.
            </p>
            <Button
              type='submit'
              className='shrink-0 px-5'
              disabled={!editable}
            >
              {creation.step === "sending" ? "Starting…" : "Start count"}
              <svg
                aria-hidden='true'
                viewBox='0 0 24 24'
                fill='none'
                stroke='currentColor'
                strokeWidth='2'
                className='size-4.5'
                strokeLinecap='round'
                strokeLinejoin='round'
              >
                <path d='M4 12h16m-6-6 6 6-6 6' />
              </svg>
            </Button>
          </div>
        </form>
        <RecentSessions />
      </div>
    </>
  );
}
