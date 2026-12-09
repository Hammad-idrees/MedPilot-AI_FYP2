import { useRef } from "react";
import { Square } from "lucide-react";
import "./voiceOrb.css";

/** The floating button of the voice assistant. It is the only thing that starts and stops a session. */
export function VoiceOrb({ status, active, label, onClick, onDrag }) {
  const drag = useRef(null);
  // The orb leans toward the pointer a little, which is what makes it read as a 3D object.
  const lean = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    event.currentTarget.style.setProperty("--rx", `${(-y * 26).toFixed(1)}deg`);
    event.currentTarget.style.setProperty("--ry", `${(x * 26).toFixed(1)}deg`);
  };
  // Dragging the orb moves the whole assistant around the screen; a press that barely moves is still a click.
  const down = (event) => {
    if (event.button !== 0) return;
    drag.current = { x: event.clientX, y: event.clientY, moved: false, box: event.currentTarget.getBoundingClientRect() };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const move = (event) => {
    lean(event);
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    onDrag?.(dx, dy, d.box, true);
    d.x = event.clientX;
    d.y = event.clientY;
    d.box = { left: d.box.left + dx, right: d.box.right + dx, top: d.box.top + dy, bottom: d.box.bottom + dy };
  };
  const up = (event) => {
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    window.setTimeout(() => (drag.current = null), 0);
  };
  const click = () => {
    if (drag.current?.moved) return;
    onClick();
  };
  const level = (event) => {
    event.currentTarget.style.setProperty("--rx", "0deg");
    event.currentTarget.style.setProperty("--ry", "0deg");
  };

  return (
    <button
      type="button"
      onClick={click}
      aria-pressed={active}
      title={active ? "Click to stop. Drag to move" : "Click to talk. Drag to move"}
      data-state={status}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={level}
      className="vorb-btn"
    >
      {/* the words are for screen readers only; the orb itself carries the state */}
      <span className="sr-only">{label}</span>
      <span className="vorb" aria-hidden="true">
        <span className="vorb-shadow" />
        <span className="vorb-float">
          <span className="vorb-ripple" />
          <span className="vorb-ripple" />
          <span className="vorb-tilt">
            <span className="vorb-bezel" />
            <span className="vorb-glass">
              <span className="vorb-sweep" />
              <svg className="vorb-trace" viewBox="0 0 80 24" preserveAspectRatio="none">
                <path d="M0 12 H20 L24 12 L28 3 L34 21 L38 12 H46 L49 9 L52 12 H80" />
              </svg>
            </span>
            {status === "speaking" && (
              <span className="vorb-hub">
                <span className="vorb-bars">
                  <i /> <i /> <i /> <i />
                </span>
              </span>
            )}
          </span>
          {active && (
            <span className="vorb-stop">
              <Square size={8} fill="currentColor" />
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
