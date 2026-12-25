import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { getSession, needsVerification, saveQuantity } from "../../api.js";
import Button from "../../components/Button.jsx";
import StatusMessage from "../../components/StatusMessage.jsx";
import { isSessionId } from "../../validation.js";
import CountForm from "./CountForm.jsx";

export default function SessionPage({ id }) {
  const [session, setSession] = useState(null);
  const [request, setRequest] = useState({ step: "loading" });
  const activeRequest = useRef(null);

  const load = useCallback(
    async (attempt, cause) => {
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;
      setRequest({ step: attempt ? "checking" : "loading" });

      try {
        const fresh = await getSession(id, controller.signal);
        if (controller.signal.aborted) return;
        setSession(fresh);
        if (!attempt) {
          setRequest({ step: "loaded" });
          return;
        }

        if (fresh.phase !== attempt.phase) {
          setRequest({ step: "closed", error: cause });
          return;
        }
        const current = fresh.rows.find((row) => row.sku === attempt.sku);
        if (current?.quantity === attempt.quantity) {
          setRequest({ step: "recorded", sku: attempt.sku });
          return fresh;
        }
        const step = fresh.revision === attempt.revision ? "retry" : "conflict";
        setRequest({ step, error: cause, attempt });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (!attempt || error.code === "SESSION_NOT_FOUND") {
          setSession(null);
          setRequest({ step: "loadFailed", error });
        } else {
          setRequest({ step: "unconfirmed", error, cause, attempt });
        }
      } finally {
        if (activeRequest.current === controller) activeRequest.current = null;
      }
    },
    [id],
  );

  useEffect(() => {
    if (isSessionId(id)) load();
    return () => activeRequest.current?.abort();
  }, [id, load]);

  async function save(sku, quantity) {
    if (activeRequest.current || request.step === "unconfirmed") return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setRequest({ step: "saving" });

    try {
      const saved = await saveQuantity(
        session,
        sku,
        quantity,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSession(saved);
      setRequest({ step: "saved", sku, quantity });
      return saved;
    } catch (error) {
      if (controller.signal.aborted) return;
      if (needsVerification(error) || error.status === 409) {
        const { phase, revision } = session;
        return load({ phase, revision, sku, quantity }, error);
      }
      if (error.code === "SESSION_NOT_FOUND") {
        setSession(null);
        setRequest({ step: "loadFailed", error });
      } else {
        setRequest({ step: "rejected", error });
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }

  function renderSession() {
    if (!isSessionId(id)) {
      return (
        <>
          <h1 className='text-2xl font-semibold tracking-tight'>
            Invalid session link
          </h1>
          <StatusMessage tone='error'>
            Choose an existing count from recent sessions.
          </StatusMessage>
        </>
      );
    }
    if (!session) {
      return (
        <>
          <h1 className='text-2xl font-semibold tracking-tight'>Stock count</h1>
          {request.step === "loading" ? (
            <StatusMessage>Loading saved quantities…</StatusMessage>
          ) : (
            <>
              <StatusMessage error={request.error} />
              {request.error?.code !== "SESSION_NOT_FOUND" && (
                <Button variant='secondary' onClick={() => load()}>
                  Retry loading
                </Button>
              )}
            </>
          )}
        </>
      );
    }
    if (session.phase !== "first_count") {
      return (
        <>
          <h1 className='text-2xl font-semibold tracking-tight wrap-anywhere'>
            {session.shelf}
          </h1>
          <StatusMessage tone='warning'>
            The first count has closed.{" "}
            {session.phase === "complete"
              ? "This session is complete."
              : "The shelf is now in recount."}
          </StatusMessage>
        </>
      );
    }

    return (
      <CountForm
        key={session.phase}
        session={session}
        request={request}
        onSave={save}
        onVerify={() => load(request.attempt, request.cause)}
        onEdit={() => setRequest({ step: "editing" })}
      />
    );
  }

  return (
    <div className='mx-auto max-w-2xl space-y-5'>
      <Link
        to='/'
        className='inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-slate-600 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-700'
      >
        <span aria-hidden='true'>←</span> Back to preparation
      </Link>
      {renderSession()}
    </div>
  );
}
