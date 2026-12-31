const paths = {
  back: 'M15 5l-7 7 7 7', search: 'M11 4.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM16 16l4.5 4.5', plus: 'M12 5v14M5 12h14',
  bookmark: 'M7 4h10v16l-5-4-5 4z', toc: 'M4 6h16M4 12h16M4 18h10', note: 'M5 4h14v11l-5 5H5zM14 20v-5h5',
  listen: 'M4 15v-3a8 8 0 0116 0v3M3 14h4.5v6H4.5A1.5 1.5 0 013 18.5zM21 14h-4.5v6h3a1.5 1.5 0 001.5-1.5z',
  timer: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 7.5V12l3 2', close: 'M6 6l12 12M18 6L6 18', copy: 'M8 8h11v12H8zM5 16V4h10',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', more: 'M12 5.5v.01M12 12v.01M12 18.5v.01', sync: 'M20 11a8 8 0 00-14-4L4 9M4 4v5h5M4 13a8 8 0 0014 4l2-2M20 20v-5h-5',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', list: 'M4 6h16M4 12h16M4 18h16', grid: 'M4 4h7v10H4zM13 4h7v10h-7zM4 17h7v3H4zM13 17h7v3h-7z',
}
export type IconName = keyof typeof paths
export const Icon = ({ name, size = 24, fill }: { name: IconName; size?: number; fill?: boolean }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={name === 'more' ? 3 : 1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>

const solid = { play: 'M8 5v14l11-7z', pause: 'M6 5h4.2v14H6zM13.8 5H18v14h-4.2z', prev: 'M19 6v12l-9-6zM5 6h2.6v12H5z', next: 'M5 6v12l9-6zM16.4 6H19v12h-2.6z' }
export const Solid = ({ name, size = 26 }: { name: keyof typeof solid; size?: number }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={solid[name]} /></svg>
