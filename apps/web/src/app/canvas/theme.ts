/** Colours the canvas uses. The page chrome gets the same look from CSS variables. */
export interface CanvasTheme {
  name: 'light' | 'dark';
  background: string;
  dot: string;
  /** Text and lines drawn straight onto the board (labels, connectors). */
  canvasText: string;
  /** Outline of shapes. */
  stroke: string;
  /** Fill for a rectangle or ellipse that has no colour of its own. */
  shapeFill: string;
  frameTint: string;
  frameHeader: string;
  frameBorder: string;
  frameLabel: string;
  accent: string;
  handleFill: string;
  shadow: string;
  shadowSoft: string;
  panel: string;
  panelBorder: string;
}

export const LIGHT_THEME: CanvasTheme = {
  name: 'light',
  background: '#f6f1e7',
  dot: '#d9cfb8',
  canvasText: '#2b2f45',
  stroke: '#4b5170',
  shapeFill: '#ffffff',
  frameTint: 'rgba(91, 91, 240, 0.045)',
  frameHeader: 'rgba(91, 91, 240, 0.12)',
  frameBorder: 'rgba(91, 91, 240, 0.55)',
  frameLabel: '#3f3fc4',
  accent: '#5b5bf0',
  handleFill: '#ffffff',
  shadow: 'rgba(20, 23, 43, 0.18)',
  shadowSoft: 'rgba(20, 23, 43, 0.1)',
  panel: 'rgba(255, 253, 248, 0.92)',
  panelBorder: 'rgba(20, 23, 43, 0.12)',
};

export const DARK_THEME: CanvasTheme = {
  name: 'dark',
  background: '#1b2040',
  dot: '#2f3763',
  canvasText: '#e9ebf7',
  stroke: '#9aa2d6',
  shapeFill: '#262c52',
  frameTint: 'rgba(143, 157, 255, 0.07)',
  frameHeader: 'rgba(143, 157, 255, 0.2)',
  frameBorder: 'rgba(143, 157, 255, 0.6)',
  frameLabel: '#c5ccff',
  accent: '#8f9dff',
  handleFill: '#1b2040',
  shadow: 'rgba(8, 10, 30, 0.45)',
  shadowSoft: 'rgba(8, 10, 30, 0.3)',
  panel: 'rgba(37, 43, 79, 0.92)',
  panelBorder: 'rgba(255, 255, 255, 0.1)',
};

export const themeByName = (name: 'light' | 'dark'): CanvasTheme =>
  name === 'dark' ? DARK_THEME : LIGHT_THEME;

/** Dark text on light fills and the other way round, judged by perceived brightness. */
export function readableInk(fill: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(fill);
  if (!match) return '#2b2f45';
  const value = parseInt(match[1]!, 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness > 140 ? '#2b2f45' : '#f1f2ff';
}
