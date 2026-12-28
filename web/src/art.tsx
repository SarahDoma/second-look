// Drawings and icons.
import type { ReactNode } from "react";

/** Two overlapping lenses: a look, and a second one. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 48 32" aria-hidden="true">
      <circle cx="16" cy="16" r="12.5" fill="none" stroke="currentColor" strokeWidth="5" />
      <circle cx="32" cy="16" r="15" fill="currentColor" />
      <circle cx="36" cy="12" r="4.5" className="logo-glint" />
    </svg>
  );
}

const ICONS = {
  vault: (
    <>
      <rect x="3" y="4" width="18" height="15" rx="3" />
      <circle cx="12" cy="11.5" r="3.5" />
      <path d="M7 19v2M17 19v2" />
    </>
  ),
  shield: <path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 5a3.5 3.5 0 010 6.5M18 14.5c2 .8 3.2 2.6 3.5 5.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
};

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** A round badge with someone's initial, and a tick if they're trusted. */
export function Avatar({ name, trusted = false }: { name?: string; trusted?: boolean }) {
  const initial = /\p{L}|\p{N}/u.exec(name ?? "")?.[0].toUpperCase();
  return (
    <span className={trusted ? "avatar trusted" : "avatar"} aria-hidden="true">
      {initial ?? "?"}
      {trusted && (
        <i>
          <Icon name="check" />
        </i>
      )}
    </span>
  );
}

/** How far a payment has got on its way out. It reaches the end when the wait is over. */
export function Track({ progress, end }: { progress: number; end: ReactNode }) {
  return (
    <div className="track" aria-hidden="true">
      <span className="stop-end">
        <Icon name="vault" />
      </span>
      <span className="rail">
        <span className="coin" style={{ left: `${progress * 100}%` }} />
      </span>
      {end}
    </div>
  );
}

/** The whole idea in one picture: one lane runs straight through, the other has a gate. */
export function Lanes() {
  return (
    <svg
      className="lanes"
      viewBox="0 0 600 430"
      role="img"
      aria-label="Money leaves a safe on two paths. The path to a trusted friend is clear. The path to a stranger is blocked by a gate, next to a guardian."
    >
      <g className="lane">
        <path d="M180 180C280 180 300 84 470 84" />
        <path d="M180 262C280 262 300 340 470 340" />
      </g>

      <g className="safe">
        <path d="M44 316v22M166 316v22" stroke="#16130a" strokeWidth="22" strokeLinecap="round" />
        <rect x="14" y="126" width="182" height="196" rx="28" fill="#16130a" />
        <path d="M168 126a28 28 0 0128 28v140a28 28 0 01-28 28z" fill="#000" />
        <rect x="34" y="146" width="142" height="156" rx="16" fill="none" stroke="#57503a" strokeWidth="5" />
        <circle cx="105" cy="224" r="42" fill="#fff" />
        <circle cx="105" cy="224" r="42" fill="none" stroke="#d8d3c3" strokeWidth="7" />
        <path d="M105 198v52M82.5 211l45 26M82.5 237l45-26" stroke="#16130a" strokeWidth="8" strokeLinecap="round" />
        <circle cx="105" cy="224" r="10" fill="#16130a" />
      </g>

      <clipPath id="friend">
        <circle cx="520" cy="84" r="56" />
      </clipPath>
      <g clipPath="url(#friend)">
        <circle cx="520" cy="84" r="56" fill="#fff" />
        <path d="M486 92c-8-46 14-60 34-60s42 14 34 60c-2 16-66 16-68 0z" fill="#3a2015" />
        <path d="M468 150c2-34 24-42 52-42s50 8 52 42z" fill="#0c7a4a" />
        <path d="M509 92h22v20c-4 8-18 8-22 0z" fill="#a9653f" />
        <ellipse cx="520" cy="76" rx="22" ry="25" fill="#c47b50" />
        <path d="M497 70c8-2 20-8 25-18 6 10 14 14 21 16 0-22-10-30-23-30s-24 10-23 32z" fill="#3a2015" />
        <path d="M511 84c4 7 14 7 18 0" fill="none" stroke="#3a2015" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="512" cy="74" r="2.8" fill="#3a2015" />
        <circle cx="529" cy="74" r="2.8" fill="#3a2015" />
      </g>
      <circle cx="562" cy="122" r="17" fill="#0c7a4a" stroke="#ffd22e" strokeWidth="5" />
      <path d="M554 122l6 6 10-11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />

      <clipPath id="stranger">
        <circle cx="520" cy="340" r="56" />
      </clipPath>
      <g clipPath="url(#stranger)">
        <circle cx="520" cy="340" r="56" fill="#fff" />
        <path d="M462 410c0-40 18-46 26-56 2-34 14-50 32-50s30 16 32 50c8 10 26 16 26 56z" fill="#6b675a" />
        <path d="M520 304c18 0 30 16 32 50 8 10 26 16 26 56h-40z" fill="#565246" />
        <ellipse cx="520" cy="344" rx="21" ry="27" fill="#16130a" />
        <circle cx="512" cy="342" r="4" fill="#fff" />
        <circle cx="529" cy="342" r="4" fill="#fff" />
      </g>

      <clipPath id="guardian">
        <circle cx="336" cy="214" r="46" />
      </clipPath>
      <g clipPath="url(#guardian)">
        <circle cx="336" cy="214" r="46" fill="#fff" />
        <path d="M292 270c2-30 20-36 44-36s42 6 44 36z" fill="#1c4fd6" />
        <path d="M327 218h18v18c-4 6-14 6-18 0z" fill="#d99a74" />
        <ellipse cx="336" cy="206" rx="18" ry="21" fill="#eeb48f" />
        <path d="M317 204c-2-20 8-28 20-28s20 8 18 26c-4-6-6-10-8-12-8 4-22 4-26 4-2 2-3 6-4 10z" fill="#8d8878" />
        <g fill="none" stroke="#16130a" strokeWidth="2.8">
          <circle cx="328.5" cy="206" r="6" />
          <circle cx="343.5" cy="206" r="6" />
        </g>
      </g>

      <circle className="mover through" r="14" />
      <circle className="mover held" r="14" />

      <g className="gate">
        <rect x="318" y="268" width="20" height="92" rx="6" fill="#fff" />
        <path d="M318 278l20-8v16l-20 8zM318 308l20-8v16l-20 8zM318 338l20-8v16l-20 8z" fill="#d11f1f" />
        <rect x="318" y="268" width="20" height="92" rx="6" fill="none" stroke="#16130a" strokeWidth="4" />
      </g>

      <g className="lane-labels">
        <text x="330" y="66" textAnchor="middle">Someone you trust</text>
        <text x="392" y="222">Guardian</text>
        <text x="318" y="400" textAnchor="middle">Someone new</text>
      </g>
    </svg>
  );
}
