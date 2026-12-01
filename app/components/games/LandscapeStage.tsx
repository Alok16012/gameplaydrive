"use client";

import { useEffect, useState } from "react";

// Full-screen landscape stage for the card tables (Teen Patti, Rummy), like native card-game apps.
// In landscape it simply fills the screen. Held upright, the stage is rotated 90° so the table is still
// wide; pop-up sheets render inside it (the rotated stage is their containing block) and rotate with it.

export function LandscapeStage({ children, className = "table-room", fit = false }: { children: React.ReactNode; className?: string; fit?: boolean }) {
  const [portrait, setPortrait] = useState(false);
  // `fit`: on a big landscape screen (laptop / desktop) the table is laid out at a phone-landscape size and scaled
  // up as a whole, so seats, cards and buttons grow with the felt instead of a huge table with tiny pieces.
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const m = window.matchMedia("(orientation: portrait)");
    const sync = () => {
      setPortrait(m.matches);
      const h = window.innerHeight;
      setScale(fit && !m.matches && h > 520 ? Math.min(2.4, h / FIT_HEIGHT) : 1);
    };
    sync();
    m.addEventListener("change", sync);
    window.addEventListener("resize", sync);
    return () => { m.removeEventListener("change", sync); window.removeEventListener("resize", sync); };
  }, [fit]);
  const scaled = !portrait && scale > 1;
  return (
    <div className={`fixed inset-0 z-40 overflow-hidden ${className}`}>
      <div
        className={portrait ? "stage-rotated" : scaled ? "absolute top-0 left-0" : "absolute inset-0"}
        style={scaled ? { width: `${100 / scale}vw`, height: `${100 / scale}dvh`, transform: `scale(${scale})`, transformOrigin: "top left" } : undefined}
      >
        {children}
      </div>
    </div>
  );
}

/** Height (CSS px) a `fit` table is laid out at before scaling: a typical phone held sideways. */
const FIT_HEIGHT = 430;
