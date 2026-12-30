"use client";

/**
 * Sunflower toggle - the React component.
 *
 *   const [dark, setDark] = useState(false);
 *   <SunflowerToggle checked={dark} onChange={setDark} size={64} />
 *
 * A real switch underneath: it works with the keyboard, screen readers and
 * prefers-reduced-motion. MIT licensed.
 * Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import React, { useEffect, useRef, useState } from "react";
import { ASPECT, createSunflower, type Sunflower, type SunflowerOptions } from "./sunflower";

export interface SunflowerToggleProps {
  /** Whether it's dark. Leave it out and the switch keeps track itself. */
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (dark: boolean) => void;
  /** Height in pixels. It's 2.3 times as wide, and the petals reach past it. */
  size?: number;
  /**
   * How far the petals fly: pixels past the switch, "page" for the whole
   * window, or a ref to the element they should fill.
   */
  roam?: number | "page" | React.RefObject<HTMLElement | null>;
  /** Called with the daylight, 1 to 0, as it drains and returns. */
  onLight?: SunflowerOptions["onLight"];
  /** What a screen reader calls it. */
  label?: string;
  className?: string;
  testId?: string;
}

export function SunflowerToggle({
  checked,
  defaultChecked = false,
  onChange,
  size = 64,
  roam,
  onLight,
  label = "Dark mode",
  className,
  testId,
}: SunflowerToggleProps) {
  const [own, setOwn] = useState(defaultChecked);
  const dark = checked ?? own;

  const button = useRef<HTMLButtonElement>(null);
  const flower = useRef<Sunflower | null>(null);
  const [plain, setPlain] = useState(false);

  // The engine is made once, so it reads the latest props through refs.
  const latest = useRef({ dark, onLight });
  latest.current = { dark, onLight };

  useEffect(() => {
    if (!button.current) return;
    flower.current = createSunflower(button.current, {
      size,
      dark: latest.current.dark,
      roam: roam && typeof roam === "object" ? (roam.current ?? undefined) : roam,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      onLight: (light, x) => latest.current.onLight?.(light, x),
    });
    setPlain(!flower.current);
    return () => {
      flower.current?.destroy();
      flower.current = null;
    };
  }, [size, roam]);

  useEffect(() => flower.current?.set(dark), [dark]);

  return (
    <button
      ref={button}
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label={label}
      data-testid={testId}
      className={className}
      onClick={() => {
        setOwn(!dark);
        onChange?.(!dark);
      }}
      onPointerDown={() => flower.current?.press(true)}
      onPointerUp={() => flower.current?.press(false)}
      onPointerLeave={() => flower.current?.press(false)}
      onPointerCancel={() => flower.current?.press(false)}
      style={{
        position: "relative",
        display: "block",
        width: size * ASPECT,
        height: size,
        padding: 0,
        border: 0,
        borderRadius: size,
        background: plain ? "rgb(127 127 127 / 0.3)" : "none",
        cursor: "pointer",
        touchAction: "manipulation",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      {/* No WebGL2: a plain knob, so the switch still works. */}
      {plain && (
        <span
          style={{
            position: "absolute",
            top: size * 0.1,
            left: dark ? size * 0.1 : size * (ASPECT - 0.9),
            width: size * 0.8,
            height: size * 0.8,
            borderRadius: "50%",
            background: dark ? "#8a5a1c" : "#f5b301",
          }}
        />
      )}
    </button>
  );
}
