function svgCursor(svg: string, hotX: number, hotY: number, fallback: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotX} ${hotY}, ${fallback}`
}

export const CURSOR_SELECT = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4.5 3.5L19.5 11.5L12.5 13.5L9.5 20.5L4.5 3.5Z" fill="#111111" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  4,
  3,
  'default',
)

export const CURSOR_HAND = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 12V5.5a1.25 1.25 0 0 1 2.5 0V11m0-5.5V4.25a1.25 1.25 0 0 1 2.5 0V11m0-5.25a1.25 1.25 0 0 1 2.5 0V12m0-4.25a1.25 1.25 0 0 1 2.5 0v6.5c0 3.6-2.7 6.25-6.25 6.25h-.5c-2.5 0-4.3-1.2-5.6-3.4l-2-3.4a1.25 1.25 0 0 1 2.15-1.25L9 14.5" fill="#111111" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  12,
  12,
  'grab',
)

export const CURSOR_GRABBING = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M8.5 11V8.5a1.25 1.25 0 0 1 2.5 0V11m0-2.5V7.75a1.25 1.25 0 0 1 2.5 0V11m0-2.5a1.25 1.25 0 0 1 2.5 0V11m0-1.5a1.25 1.25 0 0 1 2.5 0v4.75c0 3.3-2.5 5.75-5.75 5.75h-.5c-2.3 0-4-1.1-5.2-3.1l-1.6-2.7a1.25 1.25 0 0 1 2.1-1.2L8.5 14" fill="#111111" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  12,
  12,
  'grabbing',
)

export const CURSOR_TEXT = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M7 5h6M10 5v14M7 19h6" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/><path d="M7 5h6M10 5v14M7 19h6" stroke="#111111" stroke-width="1.6" stroke-linecap="round"/></svg>',
  10,
  12,
  'text',
)

export const CURSOR_PEN = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M3 3l5.5 13.5 2.7-4.3 4.3-2.7L3 3z" fill="#111111" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/><circle cx="8.8" cy="8.8" r="1.2" fill="#ffffff"/></svg>',
  3,
  3,
  'crosshair',
)

export const CURSOR_FRAME = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M12 4v16M4 12h16" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/><path d="M12 4v16M4 12h16" stroke="#111111" stroke-width="1.5" stroke-linecap="round"/></svg>',
  12,
  12,
  'crosshair',
)
