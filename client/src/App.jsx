import { Link, Route, Routes, useParams } from "react-router";
import PreparePage from "./features/preparation/PreparePage.jsx";
import SessionPage from "./features/sessions/SessionPage.jsx";

function Header() {
  return (
    <header className='border-b border-slate-200 bg-white'>
      <div className='mx-auto flex min-h-17 max-w-6xl items-center justify-between gap-4 px-4 sm:px-8'>
        <Link
          to='/'
          className='inline-flex min-h-11 items-center gap-2.5 rounded-md text-xl font-bold tracking-tight text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700'
        >
          <svg
            aria-hidden='true'
            viewBox='0 0 36 36'
            className='size-9'
            fill='none'
          >
            <rect width='36' height='36' rx='10' className='fill-emerald-700' />
            <path d='m18 6.5 10.5 5.7L18 18 7.5 12.2Z' fill='white' />
            <path
              d='m7.5 16.5 10.5 5.7 10.5-5.7m-21 5.8L18 28l10.5-5.7'
              stroke='white'
              strokeWidth='2.6'
              strokeLinejoin='round'
              strokeLinecap='round'
            />
          </svg>
          SecondCount
        </Link>
        <span className='hidden items-center gap-2 text-sm font-medium text-slate-600 sm:inline-flex'>
          <svg
            aria-hidden='true'
            viewBox='0 0 24 24'
            className='size-4.5'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.7'
          >
            <ellipse cx='12' cy='5' rx='8' ry='3' />
            <path d='M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0' />
          </svg>
          Local workspace
        </span>
      </div>
    </header>
  );
}

function SessionRoute() {
  const { id } = useParams();
  return <SessionPage key={id} id={id} />;
}

function NotFound() {
  return (
    <section className='mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm'>
      <h1 className='text-2xl font-semibold'>Page not found</h1>
      <Link
        to='/'
        className='mt-4 inline-flex font-medium text-emerald-800 underline underline-offset-4'
      >
        Return to preparation
      </Link>
    </section>
  );
}

export default function App() {
  return (
    <div className='min-h-dvh bg-slate-50 font-sans text-slate-900 antialiased'>
      <Header />
      <main className='mx-auto w-full max-w-6xl px-4 py-7 sm:px-8 sm:py-10'>
        <Routes>
          <Route path='/' element={<PreparePage />} />
          <Route path='/sessions/:id' element={<SessionRoute />} />
          <Route path='*' element={<NotFound />} />
        </Routes>
      </main>
    </div>
  );
}
