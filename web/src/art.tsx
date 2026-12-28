// Drawings and icons.
import type { ReactNode } from "react";

/** The stop button, small enough for the header. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 46 36" aria-hidden="true">
      <path d="M1 24c0-5 10-9 22-9s22 4 22 9v3c0 5-10 9-22 9S1 32 1 27z" className="art-base" />
      <path d="M7 11v12c0 4 7 7 16 7s16-3 16-7V11z" fill="#a81512" />
      <ellipse cx="23" cy="11" rx="16" ry="8.5" fill="#f23b2d" />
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

/** The big red button. `covered` puts a clear lid over it, for when there's nothing to stop. */
export function StopArt({ covered = false }: { covered?: boolean }) {
  return (
    <svg className="stop-art" viewBox={covered ? "0 0 460 336" : "0 72 460 264"} aria-hidden="true">
      <defs>
        <linearGradient id="cap-top" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#ff5a45" />
          <stop offset="1" stopColor="#e02b20" />
        </linearGradient>
        <linearGradient id="cap-side" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#c91f18" />
          <stop offset="1" stopColor="#8f0f10" />
        </linearGradient>
        {/* The part of the cap that has sunk into the base is out of sight. */}
        <clipPath id="above-well">
          <path d="M0 0h460v242h-58a172 56 0 01-344 0H0z" />
        </clipPath>
      </defs>
      <path
        d="M20 256c0-41 94-74 210-74s210 33 210 74v6c0 41-94 74-210 74S20 303 20 262z"
        className="art-base"
      />
      <ellipse cx="230" cy="250" rx="210" ry="70" className="art-base-top" />
      <ellipse cx="230" cy="242" rx="172" ry="56" fill="#22070a" />
      <g clipPath="url(#above-well)">
        <g className="cap">
          <path d="M76 140v84c0 30 68 54 154 54s154-24 154-54v-84z" fill="url(#cap-side)" />
          <ellipse cx="230" cy="140" rx="154" ry="62" fill="url(#cap-top)" />
          <path
            d="M100 128c14-28 66-44 130-44 44 0 84 8 108 22-34-8-70-10-106-8-56 2-100 12-132 30z"
            fill="#ff9a86"
          />
          <text x="230" y="230" textAnchor="middle" transform="scale(1 .7)">
            STOP
          </text>
        </g>
      </g>
      {covered && (
        <g className="lid">
          <path d="M40 246V120C40 50 125 8 230 8s190 42 190 112v126c0 34-85 62-190 62S40 280 40 246z" />
          <path d="M72 208V126c0-40 34-68 84-82" />
        </g>
      )}
    </svg>
  );
}

/** A stop button that really stops something. It stays down while the network confirms. */
export function StopButton({
  label,
  pressed = false,
  disabled = false,
  onPress,
}: {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      className={pressed ? "stopper pressed" : "stopper"}
      disabled={disabled}
      onClick={onPress}
    >
      <StopArt />
      <span>{label}</span>
    </button>
  );
}

/** The same payment on the two people's phones. */
export function Phones() {
  return (
    <div className="phones">
      <figure>
        <div className="phone" aria-hidden="true">
          <div className="phone-top">
            <small>In your vault</small>
            <strong>1,900 XLM</strong>
          </div>
          <div className="phone-body">
            <b>Waiting to leave</b>
            <div className="phone-slip">
              <strong>3,000 XLM</strong>
              <small>to Bank security team</small>
              <Track progress={0.4} end={<Avatar name="B" />} />
              <small>0:41 left to stop it</small>
            </div>
          </div>
        </div>
        <figcaption>
          <h3>You see it waiting</h3>
          <p>A payment to someone new doesn't leave at once. You can change your mind until it does.</p>
        </figcaption>
      </figure>
      <figure>
        <div className="phone" aria-hidden="true">
          <div className="phone-top guard-top">
            <strong>This needs a second look</strong>
          </div>
          <div className="phone-body">
            <div className="phone-slip">
              <strong>3,000 XLM</strong>
              <small>to someone new</small>
            </div>
            <StopArt />
          </div>
        </div>
        <figcaption>
          <h3>Your guardian can stop it</h3>
          <p>They see the same payment on their own phone. One press sends the money back to your vault.</p>
        </figcaption>
      </figure>
    </div>
  );
}
