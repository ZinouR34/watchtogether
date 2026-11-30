"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Signature effect: the stream "lights the room". A tiny canvas samples the video
 * a few times per second and is blown up + blurred behind the player, so the
 * dark UI picks up the colours of whatever is on screen. ~48×27 px of work per
 * sample, so the cost is negligible.
 */
export function AmbientGlow({ videoRef, active }: { videoRef: RefObject<HTMLVideoElement | null>; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!active || !canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || document.hidden) return;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {
        // video not ready
      }
    };
    draw();
    const id = setInterval(draw, reduced ? 1500 : 250);
    return () => clearInterval(id);
  }, [active, videoRef]);

  return (
    <canvas
      ref={canvasRef}
      width={48}
      height={27}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-[-6%] h-[112%] w-[112%] blur-[70px] saturate-150 transition-opacity duration-1000 ${active ? "opacity-50" : "opacity-0"}`}
    />
  );
}
