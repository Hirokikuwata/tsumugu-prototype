"use client";

import { useEffect, useState } from "react";
import { SPLASH_MS, SPLASH_REDUCED_MS } from "@/lib/splash";

/**
 * Opening logo, the same mark as the promotional video: a dot, a thread that draws the
 * speaker's bubble, then the listener's bubble and the wordmark; then everything fades
 * into the app. It is in the server HTML so the app never flashes first; the inline
 * script in the layout hides it before paint when it was already shown in this tab.
 */
export function SplashScreen() {
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (document.documentElement.getAttribute("data-splash") === "skip") {
      setDone(true);
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setDone(true), reduced ? SPLASH_REDUCED_MS : SPLASH_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (done) return null;
  return (
    <div className="splash" role="img" aria-label="つむぐ">
      <svg className="splash-logo" viewBox="0 0 1000 260" aria-hidden="true">
        <g transform="translate(14,18)">
          <path
            className="splash-thread"
            pathLength={1}
            d="M14 200 C30 200 26 178 40 172 C52 166 50 152 46 142 L54 124 C28 110 20 90 24 74 C32 44 64 28 98 30 C136 32 158 58 152 88 C148 108 128 122 100 124 C84 125 68 124 54 124"
            fill="none"
            stroke="#2f6b4f"
            strokeWidth={14}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle className="splash-dot" cx={14} cy={200} r={11} fill="#e0703a" />
          <path
            className="splash-listener"
            d="M166 186 L190 204 L150 189 C122 186 104 166 106 144 C108 120 132 104 160 106 C188 108 206 128 204 152 C202 170 188 184 166 186 Z"
            fill="#e0703a"
            stroke="#2f6b4f"
            strokeWidth={14}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <g className="splash-word">
          <text
            x={270}
            y={168}
            fontFamily="Hiragino Maru Gothic ProN, Hiragino Sans, sans-serif"
            fontSize={150}
            fill="#2f6b4f"
            stroke="#2f6b4f"
            strokeWidth={5}
            strokeLinejoin="round"
            letterSpacing={6}
          >
            つむぐ
          </text>
          <text x={276} y={232} fontFamily="Hiragino Sans, sans-serif" fontWeight={700} fontSize={34} fill="#26251f" letterSpacing={17}>
            tsumugu
          </text>
        </g>
      </svg>
      <p className="splash-powered">Powered by Google Gemini</p>
    </div>
  );
}
