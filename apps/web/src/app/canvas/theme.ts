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
  background: '#f4f5fa',
  dot: '#d3d7e6',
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
  panel: 'rgba(255, 255, 255, 0.9)',
  panelBorder: 'rgba(20, 23, 43, 0.12)',
};

export const DARK_THEME: CanvasTheme = {
  name: 'dark',
  background: '#0d0f1d',
  dot: '#23274a',
  canvasText: '#e9ebff',
  stroke: '#8a90c4',
  shapeFill: '#1c1f3a',
  frameTint: 'rgba(139, 124, 255, 0.07)',
  frameHeader: 'rgba(139, 124, 255, 0.2)',
  frameBorder: 'rgba(139, 124, 255, 0.6)',
  frameLabel: '#c0baff',
  accent: '#8b7cff',
  handleFill: '#0d0f1d',
  shadow: 'rgba(0, 0, 0, 0.5)',
  shadowSoft: 'rgba(0, 0, 0, 0.35)',
  panel: 'rgba(24, 27, 52, 0.9)',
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
