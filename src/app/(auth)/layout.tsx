import { Logo } from "@/components/layout/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div className="pointer-events-none absolute left-1/2 top-[-20%] h-[640px] w-[900px] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgb(109_93_252/0.22),rgb(63_123_245/0.08)_60%,transparent)] blur-2xl" />
      <header className="relative mx-auto flex h-16 w-full max-w-6xl items-center px-5">
        <Logo />
      </header>
      <main id="main" className="relative flex flex-1 items-start justify-center px-5 pt-8 pb-16 sm:items-center sm:pt-0">
        <div className="w-full max-w-[400px]">{children}</div>
      </main>
    </div>
  );
}
