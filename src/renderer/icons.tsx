import type { CSSProperties } from 'react'

const paths = {
  reply: <><path d="M9 10H5l4-4M5 10h9a5 5 0 0 1 5 5v3" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></>,
  library: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M9 4v16m4-11h3m-3 5h3" /></>,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z" />,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></>,
  folder: <path d="M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  settings: <><path d="m9 4 1-2h4l1 2 3 2 2 .5 2 3.5-1 2 0 3 1 2-2 3.5-2-.5-3 2-1 2h-4l-1-2-3-2-2 .5L2 17l1-2v-3l-1-2 2-3.5L6 6Z" transform="translate(2 0) scale(.85)" /><circle cx="12" cy="12" r="3" /></>,
  transfer: <><path d="M7 3v13m-4-4 4 4 4-4m6 9V8m-4 4 4-4 4 4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M15 8V4H4v11h4" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></>,
  edit: <><path d="m14 5 5 5M4 20l5-1L21 7l-5-5L4 14Z" /></>,
  trash: <><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7" /></>,
}

export function Icon({ name, size = 18, filled = false, style }: { name: keyof typeof paths; size?: number; filled?: boolean; style?: CSSProperties }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={style}>{paths[name]}</svg>
}
