import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const IconHome = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
  </svg>
);

/** Gökyüzü: takımyıldız */
export const IconSky = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5.5 17.5 9.5 9l6 3.5L19 5" strokeWidth={1.4} />
    <circle cx="5.5" cy="17.5" r="1.9" fill="currentColor" />
    <circle cx="9.5" cy="9" r="1.5" fill="currentColor" />
    <circle cx="15.5" cy="12.5" r="1.5" fill="currentColor" />
    <circle cx="19" cy="5" r="1.9" fill="currentColor" />
  </svg>
);

export const IconGlobe = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="8.8" />
    <path d="M3.2 12h17.6M12 3.2c2.6 2.5 3.8 5.4 3.8 8.8s-1.2 6.3-3.8 8.8c-2.6-2.5-3.8-5.4-3.8-8.8S9.4 5.7 12 3.2z" />
  </svg>
);

export const IconPlay = (p: P) => (
  <svg {...base} {...p}>
    <path d="M7.5 5.2v13.6L18.5 12z" />
  </svg>
);

export const IconPause = (p: P) => (
  <svg {...base} {...p}>
    <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth={2.4} />
  </svg>
);

export const IconPin = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 21c4.2-4.6 6.3-8 6.3-11A6.3 6.3 0 0 0 5.7 10c0 3 2.1 6.4 6.3 11z" />
    <circle cx="12" cy="10" r="2.3" />
  </svg>
);

export const IconMore = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
  </svg>
);

export const IconUndo = (p: P) => (
  <svg {...base} {...p}>
    <path d="M8.5 5 4.5 9l4 4" />
    <path d="M4.5 9h9a5.5 5.5 0 0 1 0 11H9" />
  </svg>
);

export const IconArrow = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export const IconBook = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z" />
    <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z" />
  </svg>
);

export const IconCompass = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5z" />
  </svg>
);

export const IconChart = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 20h16" />
    <path d="M7 16v-5M12 16V7M17 16v-8" />
  </svg>
);

export const IconCards = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3.5" y="6.5" width="13" height="13" rx="2" />
    <path d="M7.5 3.5h11a2 2 0 0 1 2 2v11" />
  </svg>
);

export const IconGear = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);

export const IconWarn = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 4 2.8 19.5h18.4z" />
    <path d="M12 10v4.5M12 17.2v.3" />
  </svg>
);

export const IconCheck = (p: P) => (
  <svg {...base} {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

export const IconInfo = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.8v.2" />
  </svg>
);

export const IconX = (p: P) => (
  <svg {...base} {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const IconSpark = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />
  </svg>
);

/** Uygulama logosu: çini tabakta, kuyruğu takımyıldız olan soru işareti */
export const Logo = (p: P) => (
  <svg viewBox="0 0 512 512" aria-hidden {...p}>
    <circle cx="256" cy="256" r="256" fill="#1c4bb4" />
    <circle cx="256" cy="256" r="222" fill="none" stroke="#57d3d3" strokeWidth="12" />
    <path
      d="M172 200 L222 134 L306 146 L340 214 L262 268 L256 326"
      fill="none"
      stroke="#cfe0ff"
      strokeWidth="16"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <g fill="#fff">
      <circle cx="172" cy="200" r="24" />
      <circle cx="222" cy="134" r="18" />
      <circle cx="306" cy="146" r="22" />
      <circle cx="340" cy="214" r="18" />
      <circle cx="262" cy="268" r="22" />
      <circle cx="256" cy="326" r="16" />
    </g>
    <circle cx="256" cy="394" r="30" fill="#ff8b70" />
  </svg>
);
