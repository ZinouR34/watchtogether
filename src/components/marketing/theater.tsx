import { UserAvatar } from "@/components/user-avatar";

const audience = [
  { id: "seat-a1", name: "Maya Chen", avatar: "rose" },
  { id: "seat-a2", name: "Omar Haddad", avatar: "ocean" },
  { id: "seat-a3", name: "Lina Park", avatar: "amber", speaking: true },
  { id: "seat-a4", name: "Theo Martin", avatar: "forest" },
  { id: "seat-a5", name: "Sara Ali", avatar: "aurora" },
  { id: "seat-a6", name: "Jonas Weber", avatar: "slate" },
];

/**
 * Hero signature: a lit screen throwing light onto a row of seats — the product's
 * own room layout, drawn in miniature. Purely decorative (aria-hidden).
 */
export function Theater() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-4xl select-none">
      {/* light thrown by the screen into the room */}
      <div className="glow-breathe pointer-events-none absolute inset-x-[6%] top-[8%] bottom-[-12%] rounded-[50%] bg-[radial-gradient(closest-side,rgb(109_93_252/0.55),rgb(63_123_245/0.25)_55%,transparent)] blur-3xl" />

      <div className="relative rounded-2xl border border-white/10 bg-charcoal p-1.5 shadow-[0_40px_120px_-30px_rgb(63_123_245/0.45)]">
        <div className="film relative aspect-video overflow-hidden rounded-xl">
          {/* soft "scene" shapes so the screen reads as footage, not a gradient swatch */}
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/60 to-transparent" />
          <div className="absolute left-[12%] top-[22%] h-[38%] w-[30%] rounded-full bg-white/10 blur-2xl" />
          <div className="absolute right-[14%] top-[30%] h-[30%] w-[22%] rounded-full bg-azure/30 blur-2xl" />

          <div className="absolute left-3 top-3 flex items-center gap-2 rounded-md bg-black/45 px-2 py-1 font-mono text-[11px] text-white/90 backdrop-blur sm:left-4 sm:top-4">
            <span className="tally-dot size-1.5 rounded-full bg-tally" />
            LIVE
            <span className="text-white/50">·</span>
            1080p · 30 fps
          </div>
          <div className="absolute bottom-3 left-3 right-3 flex items-center gap-3 sm:bottom-4 sm:left-4 sm:right-4">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
              <div className="h-full w-[42%] rounded-full bg-white/80" />
            </div>
            <span className="font-mono text-[11px] text-white/70">48:12</span>
          </div>
        </div>
      </div>

      {/* the seats */}
      <div className="relative mt-8 flex items-end justify-center gap-3 sm:gap-5">
        {audience.map((seat, i) => (
          <div
            key={seat.id}
            className="flex flex-col items-center gap-2"
            style={{ transform: `translateY(${Math.abs(i - 2.5) * 4}px)` }}
          >
            <UserAvatar userId={seat.id} name={seat.name} avatar={seat.avatar} size="md" speaking={seat.speaking} />
            <span className="h-1.5 w-10 rounded-full bg-white/[0.07]" />
          </div>
        ))}
      </div>

      <div className="absolute -right-2 top-[18%] hidden max-w-[210px] flex-col gap-2 lg:-right-20 lg:flex">
        <div className="rounded-2xl rounded-bl-sm border border-white/10 bg-popover/90 px-3 py-2 text-[13px] shadow-xl backdrop-blur">
          <span className="font-semibold text-[#fda4af]">Maya</span> <span className="text-white/80">that soundtrack 😮</span>
        </div>
        <div className="ms-6 rounded-2xl rounded-bl-sm border border-white/10 bg-popover/90 px-3 py-2 text-[13px] shadow-xl backdrop-blur">
          <span className="font-semibold text-[#7dd3fc]">Omar</span> <span className="text-white/80">pause at 50 for snacks?</span>
        </div>
      </div>
    </div>
  );
}
