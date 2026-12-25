import type { BoardObject, ObjectType } from '@mirro/shared';
import type { BoardStore } from './board-store';
import {
  FRAME_HEADER,
  boundsOf,
  canRotate,
  center,
  connectorEndpoints,
  containsPoint,
  distanceToSegment,
  intersects,
  rectFromPoints,
  rectOf,
  resizeRotated,
  rotateKnobPosition,
  rotatedHandlePosition,
  rotationToward,
  toLocal,
  unionRect,
  HANDLE_NAMES,
  type HandleName,
  type Point,
  type Rect,
} from './geometry';
import { minimapMapping, minimapRect, type MinimapMapping } from './minimap';
import { DEFAULT_SHAPE_COLOR, DEFAULT_STICKY_COLOR } from './palette';
import { nextNoteSpot } from './voice';
import { Renderer, type Scene } from './renderer';
import { themeByName, type CanvasTheme } from './theme';
import { Viewport } from './viewport';

export type Tool =
  'select' | 'hand' | 'sticky' | 'rect' | 'ellipse' | 'text' | 'connector' | 'frame';

export interface ControllerEvents {
  /** Selection, tool, zoom or undo availability changed; the toolbar should refresh. */
  stateChanged(): void;
  /** Called after every paint so the text-editing overlay can follow its object. */
  framePainted(): void;
}

type Original = Rect & { x2?: number; y2?: number };

type Gesture =
  | { kind: 'pan'; last: Point }
  | { kind: 'move'; start: Point; originals: Map<string, Original>; moved: boolean }
  | { kind: 'resize'; id: string; handle: HandleName; original: Rect; rotation: number }
  | { kind: 'rotate'; id: string }
  | { kind: 'endpoint'; id: string; end: 'a' | 'b' }
  | { kind: 'minimap'; mapping: MinimapMapping }
  | { kind: 'marquee'; start: Point; base: Set<string> }
  | { kind: 'draw'; type: ObjectType; start: Point }
  | { kind: 'connect'; fromId: string | null; start: Point }
  /** A note or label waiting for the finger to lift, in case a second one joins to pinch. */
  | { kind: 'place'; type: 'sticky' | 'text'; at: Point }
  /** A finger that selects what it touched if it lifts in place, and moves the board if not. */
  | { kind: 'swipe'; from: Point; last: Point; hit: string | null; moved: boolean };

/** Something draggable on the selected object. */
type HandleHit =
  | { kind: 'rotate' }
  | { kind: 'resize'; handle: HandleName }
  | { kind: 'endpoint'; end: 'a' | 'b' };

const DEFAULT_SIZES: Partial<Record<ObjectType, { w: number; h: number }>> = {
  sticky: { w: 170, h: 170 },
  rect: { w: 180, h: 110 },
  ellipse: { w: 160, h: 110 },
  text: { w: 220, h: 40 },
  frame: { w: 420, h: 300 },
};

const CLICK_SLOP = 4;
/** A finger is less steady than a mouse. */
const TAP_SLOP = 8;
const HIT_TOLERANCE = 8;
const HANDLE_RADIUS = 11;
const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  s: 'sticky',
  r: 'rect',
  o: 'ellipse',
  t: 'text',
  c: 'connector',
  f: 'frame',
};

/**
 * Turns mouse, touch and keyboard input into edits on the board.
 *
 * It owns the camera, the current tool and the local selection (selection is not
 * shared; only edits are). Every change goes through the BoardStore, so everything
 * done here is synced to other people and is undoable by this user.
 */
export class CanvasController {
  readonly view = new Viewport();
  readonly selection = new Set<string>();

  tool: Tool = 'select';
  editingId: string | null = null;
  canEdit = true;
  minimapOn = true;

  private readonly renderer: Renderer;
  private theme: CanvasTheme = themeByName('light');
  private gesture: Gesture | null = null;
  /** Fingers on the screen, by pointer id. */
  private readonly touches = new Map<number, Point>();
  /** True from the second finger landing until every finger has lifted. */
  private pinching = false;
  private marquee: Rect | null = null;
  private draftShape: Scene['draftShape'] = null;
  private draftConnector: Scene['draftConnector'] = null;
  private connectTarget: string | null = null;
  private hoverId: string | null = null;
  private spaceHeld = false;
  private width = 0;
  private height = 0;
  private frameRequested = false;
  private lastCursorSent = 0;
  private readonly cleanup: (() => void)[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly store: BoardStore,
    private readonly events: ControllerEvents,
  ) {
    this.renderer = new Renderer(canvas);
    this.listen(canvas, 'pointerdown', (e) => this.onPointerDown(e));
    this.listen(canvas, 'pointermove', (e) => this.onPointerMove(e));
    this.listen(canvas, 'pointerup', (e) => this.onPointerUp(e));
    this.listen(canvas, 'pointercancel', (e) => this.onPointerUp(e));
    this.listen(canvas, 'pointerleave', () => this.onPointerLeave());
    this.listen(canvas, 'dblclick', (e) => this.onDoubleClick(e));
    // A press (and the mouse events a tap imitates) would move focus to the canvas and close
    // the text box that has just opened.
    this.listen(canvas, 'mousedown', (e) => {
      if (this.editingId) e.preventDefault();
    });
    this.listen(canvas, 'wheel', (e) => this.onWheel(e), { passive: false });
    this.listen(canvas, 'contextmenu', (e) => e.preventDefault());
    this.listenWindow('keydown', (e) => this.onKeyDown(e));
    this.listenWindow('keyup', (e) => this.onKeyUp(e));

    const observer = new ResizeObserver(() => this.resize());
    observer.observe(canvas.parentElement ?? canvas);
    this.cleanup.push(() => observer.disconnect());

    this.cleanup.push(store.subscribe(() => this.onStoreChange()));
    store.onPresenceChange(() => this.invalidate());
    this.resize();
  }

  destroy(): void {
    this.cleanup.forEach((fn) => fn());
  }

  // ---- public controls used by the toolbar ----------------------------------

  setTool(tool: Tool): void {
    this.finishEditing();
    this.tool = tool;
    this.updateCursor();
    this.events.stateChanged();
  }

  setTheme(name: 'light' | 'dark'): void {
    this.theme = themeByName(name);
    this.invalidate();
  }

  toggleMinimap(): void {
    this.minimapOn = !this.minimapOn;
    this.events.stateChanged();
    this.invalidate();
  }

  zoomBy(factor: number): void {
    this.view.zoomAt({ x: this.width / 2, y: this.height / 2 }, factor);
    this.invalidate();
    this.events.stateChanged();
  }

  resetZoom(): void {
    this.view.zoomAt({ x: this.width / 2, y: this.height / 2 }, 1 / this.view.scale);
    this.invalidate();
    this.events.stateChanged();
  }

  fitToContent(): void {
    const rects = this.store
      .objects()
      .map((o) => (o.type === 'connector' ? this.connectorBounds(o) : boundsOf(o)));
    const bounds = unionRect(rects);
    // Leave room along the bottom for the tool dock and the minimap.
    if (bounds) this.view.fit(bounds, this.width, Math.max(200, this.height - 150));
    else {
      this.view.scale = 1;
      this.view.x = -this.width / 2;
      this.view.y = -this.height / 2;
    }
    this.invalidate();
    this.events.stateChanged();
  }

  /** Zooms and pans so the given objects fill the screen (never zooming in past 100%). */
  revealObjects(ids: Iterable<string>): void {
    const rects = [...ids].flatMap((id) => {
      const o = this.store.get(id);
      return o ? [o.type === 'connector' ? this.connectorBounds(o) : boundsOf(o)] : [];
    });
    const bounds = unionRect(rects);
    if (!bounds) return;
    this.view.fit(bounds, this.width, Math.max(200, this.height - 150), 120);
    if (this.view.scale > 1) {
      this.view.zoomAt({ x: this.width / 2, y: this.height / 2 }, 1 / this.view.scale);
      this.view.x = bounds.x + bounds.w / 2 - this.width / 2;
      this.view.y = bounds.y + bounds.h / 2 - (this.height - 150) / 2;
    }
    this.invalidate();
    this.events.stateChanged();
  }

  /** Everything currently on the board, as rectangles. */
  contentRects(): Rect[] {
    return this.store
      .objects()
      .map((o) => (o.type === 'connector' ? this.connectorBounds(o) : boundsOf(o)));
  }

  selectedObjects(): BoardObject[] {
    return [...this.selection].flatMap((id) => {
      const object = this.store.get(id);
      return object ? [object] : [];
    });
  }

  /** Where the selection is on screen, for placing the floating toolbar. */
  selectionScreenRect(): Rect | null {
    const rects = this.selectedObjects().map((o) =>
      o.type === 'connector' ? this.connectorBounds(o) : boundsOf(o),
    );
    const bounds = unionRect(rects);
    if (!bounds) return null;
    const topLeft = this.view.toScreen({ x: bounds.x, y: bounds.y });
    return {
      x: topLeft.x,
      y: topLeft.y,
      w: bounds.w * this.view.scale,
      h: bounds.h * this.view.scale,
    };
  }

  canRotateSelection(): boolean {
    return this.selectedObjects().some(canRotate);
  }

  /** Turns everything turnable in the selection by `degrees` (negative is anticlockwise). */
  rotateSelection(degrees: number): void {
    if (!this.canEdit) return;
    const targets = this.selectedObjects().filter(canRotate);
    if (targets.length === 0) return;
    this.store.stopCapturing();
    this.store.transact(() => {
      for (const object of targets) {
        const next = ((((object.rotation ?? 0) + degrees) % 360) + 360) % 360;
        this.store.patch(object.id, { rotation: Math.round(next * 10) / 10 });
      }
    });
    this.store.stopCapturing();
  }

  /** Recolours the selected notes and shapes. */
  setSelectionColor(color: string): void {
    if (!this.canEdit) return;
    this.store.stopCapturing();
    this.store.transact(() => {
      for (const object of this.selectedObjects()) {
        if (object.type === 'sticky' || object.type === 'rect' || object.type === 'ellipse') {
          this.store.patch(object.id, { color });
        }
      }
    });
  }

  deleteSelection(): void {
    if (!this.canEdit || this.selection.size === 0) return;
    this.store.stopCapturing();
    this.store.remove(this.selection);
    this.selection.clear();
    this.events.stateChanged();
  }

  duplicateSelection(): void {
    if (!this.canEdit || this.selection.size === 0) return;
    this.store.stopCapturing();
    const copies = new Map<string, string>();
    const offset = 30;
    this.store.transact(() => {
      for (const object of this.selectedObjects()) {
        if (object.type === 'connector') continue;
        const { id, z, ...rest } = object;
        void id;
        void z;
        const copy = this.store.create({
          ...rest,
          x: object.x + offset,
          y: object.y + offset,
          parentId: undefined,
        });
        copies.set(object.id, copy.id);
      }
      for (const object of this.selectedObjects()) {
        if (object.type !== 'connector') continue;
        const { id, z, ...rest } = object;
        void id;
        void z;
        const from = object.fromId ? copies.get(object.fromId) : undefined;
        const to = object.toId ? copies.get(object.toId) : undefined;
        if (from && to) {
          const copy = this.store.create({ ...rest, fromId: from, toId: to });
          copies.set(object.id, copy.id);
        }
      }
    });
    this.selection.clear();
    copies.forEach((newId) => this.selection.add(newId));
    this.events.stateChanged();
    this.invalidate();
  }

  /** The point in the world at the middle of the screen. */
  viewCenter(): { x: number; y: number } {
    return {
      x: this.view.x + this.width / 2 / this.view.scale,
      y: this.view.y + this.height / 2 / this.view.scale,
    };
  }

  /** Selects exactly these objects (ones that no longer exist are ignored). */
  selectIds(ids: Iterable<string>): void {
    this.selection.clear();
    for (const id of ids) if (this.store.get(id)) this.selection.add(id);
    this.events.stateChanged();
    this.invalidate();
  }

  /** Selects one object and moves the view so it is in the middle of the screen. */
  focusObject(id: string): void {
    const object = this.store.get(id);
    if (!object) return;
    this.selection.clear();
    this.selection.add(id);
    this.view.x = object.x + object.w / 2 - this.width / 2 / this.view.scale;
    this.view.y = object.y + object.h / 2 - this.height / 2 / this.view.scale;
    this.events.stateChanged();
    this.invalidate();
  }

  selectAll(): void {
    this.selection.clear();
    this.store.objects().forEach((o) => this.selection.add(o.id));
    this.events.stateChanged();
    this.invalidate();
  }

  /** Where the object being edited is on screen, for positioning the textarea overlay. */
  editRect(): {
    x: number;
    y: number;
    w: number;
    h: number;
    scale: number;
    object: BoardObject;
  } | null {
    const object = this.editingId ? this.store.get(this.editingId) : undefined;
    if (!object) return null;
    const topLeft = this.view.toScreen({ x: object.x, y: object.y });
    const height = object.type === 'frame' ? FRAME_HEADER : object.h;
    return {
      x: topLeft.x,
      y: topLeft.y,
      w: object.w * this.view.scale,
      h: height * this.view.scale,
      scale: this.view.scale,
      object,
    };
  }

  startEditing(id: string): void {
    const object = this.store.get(id);
    if (!this.canEdit || !object || object.type === 'connector') return;
    this.store.stopCapturing();
    this.editingId = id;
    this.selection.clear();
    this.selection.add(id);
    this.events.stateChanged();
    this.invalidate();
  }

  /** Called on every keystroke so collaborators see the text as it is typed. */
  setEditingText(text: string): void {
    if (this.editingId) this.store.patch(this.editingId, { text });
  }

  finishEditing(): void {
    if (!this.editingId) return;
    const finished = this.store.get(this.editingId);
    this.editingId = null;
    // A text label with no text is invisible, so do not leave it behind.
    if (finished?.type === 'text' && !finished.text.trim()) {
      this.selection.delete(finished.id);
      this.store.remove([finished.id]);
    }
    this.store.stopCapturing();
    this.events.stateChanged();
    this.invalidate();
  }

  // ---- pointer input --------------------------------------------------------

  private onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'touch') {
      // The first finger of a new touch: forget any whose lifting was never reported.
      if (e.isPrimary) {
        this.touches.clear();
        this.pinching = false;
      }
      this.touches.set(e.pointerId, this.screenPoint(e));
      if (this.touches.size > 1) {
        this.canvas.setPointerCapture(e.pointerId);
        this.startPinch();
        return;
      }
    }
    this.canvas.focus();
    this.finishEditing();
    this.canvas.setPointerCapture(e.pointerId);
    const screen = this.screenPoint(e);
    const world = this.view.toWorld(screen);

    if (this.inMinimap(screen)) {
      const mapping = this.currentMinimap();
      if (mapping) {
        this.gesture = { kind: 'minimap', mapping };
        this.centerViewOn(mapping.toWorld(screen));
        return;
      }
    }

    if (e.button === 1 || this.tool === 'hand' || this.spaceHeld) {
      this.gesture = { kind: 'pan', last: screen };
      this.updateCursor();
      return;
    }
    if (e.button !== 0) return;

    const tool = this.canEdit ? this.tool : 'select';
    switch (tool) {
      case 'select':
        return this.beginSelect(e, world, screen);
      case 'sticky':
      case 'text':
        if (e.pointerType !== 'touch') return this.createAt(tool, world);
        this.gesture = { kind: 'place', type: tool, at: world };
        return;
      case 'rect':
      case 'ellipse':
      case 'frame':
        this.gesture = { kind: 'draw', type: tool, start: world };
        return;
      case 'connector': {
        const target = this.hitTest(world, ['connector']);
        this.gesture = { kind: 'connect', fromId: target?.id ?? null, start: world };
        return;
      }
      default:
        return;
    }
  }

  private beginSelect(e: PointerEvent, world: Point, screen: Point): void {
    const handle = this.handleAt(screen);
    if (handle) {
      const id = [...this.selection][0]!;
      const object = this.store.get(id)!;
      this.store.stopCapturing();
      if (handle.kind === 'rotate') this.gesture = { kind: 'rotate', id };
      else if (handle.kind === 'endpoint') this.gesture = { kind: 'endpoint', id, end: handle.end };
      else {
        this.gesture = {
          kind: 'resize',
          id,
          handle: handle.handle,
          original: rectOf(object),
          rotation: object.rotation ?? 0,
        };
      }
      return;
    }

    const hit = this.hitTest(world);
    // By touch, dragging moves the board unless it starts on something already selected.
    if (e.pointerType === 'touch' && !(hit && this.selection.has(hit.id))) {
      this.gesture = {
        kind: 'swipe',
        from: screen,
        last: screen,
        hit: hit?.id ?? null,
        moved: false,
      };
      return;
    }
    if (hit) {
      if (e.shiftKey) {
        if (this.selection.has(hit.id)) this.selection.delete(hit.id);
        else this.selection.add(hit.id);
      } else if (!this.selection.has(hit.id)) {
        this.selection.clear();
        this.selection.add(hit.id);
      }
      this.events.stateChanged();
      if (this.canEdit && this.selection.has(hit.id)) {
        this.store.stopCapturing();
        this.gesture = {
          kind: 'move',
          start: world,
          originals: this.collectMovable(),
          moved: false,
        };
      }
    } else {
      const base = e.shiftKey ? new Set(this.selection) : new Set<string>();
      if (!e.shiftKey) this.selection.clear();
      this.gesture = { kind: 'marquee', start: world, base };
      this.events.stateChanged();
    }
    this.invalidate();
  }

  /** Drops whatever the first finger had started, so that two fingers only move the view. */
  private startPinch(): void {
    const gesture = this.gesture;
    this.pinching = true;
    this.gesture = null;
    if (gesture?.kind === 'move' && gesture.moved) {
      this.store.transact(() => {
        for (const [id, original] of gesture.originals) {
          const object = this.store.get(id);
          if (!object) continue;
          const { x, y, x2, y2 } = original;
          this.store.patch(id, object.type === 'connector' ? { x, y, x2, y2 } : { x, y });
        }
      });
      this.store.stopCapturing();
    }
    this.marquee = null;
    this.draftShape = null;
    this.draftConnector = null;
    this.connectTarget = null;
    this.invalidate();
  }

  private movePinch(id: number, to: Point): void {
    const [first, second] = [...this.touches.keys()];
    if (first === undefined || second === undefined) return;
    const from = [this.touches.get(first)!, this.touches.get(second)!] as const;
    this.touches.set(id, to);
    this.view.pinch(from, [this.touches.get(first)!, this.touches.get(second)!]);
    this.events.stateChanged();
    this.invalidate();
  }

  private onPointerMove(e: PointerEvent): void {
    const screen = this.screenPoint(e);
    if (this.touches.has(e.pointerId)) {
      if (this.pinching) return this.movePinch(e.pointerId, screen);
      this.touches.set(e.pointerId, screen);
    }
    const world = this.view.toWorld(screen);
    this.sendCursor(world);

    const gesture = this.gesture;
    if (!gesture) {
      this.updateHover(world);
      this.updateCursor(world, screen);
      return;
    }

    switch (gesture.kind) {
      case 'pan':
        this.view.panBy(screen.x - gesture.last.x, screen.y - gesture.last.y);
        gesture.last = screen;
        this.events.stateChanged();
        break;

      case 'swipe':
        gesture.moved ||=
          Math.hypot(screen.x - gesture.from.x, screen.y - gesture.from.y) >= TAP_SLOP;
        if (!gesture.moved) return;
        this.view.panBy(screen.x - gesture.last.x, screen.y - gesture.last.y);
        gesture.last = screen;
        this.events.stateChanged();
        break;

      case 'minimap':
        this.centerViewOn(gesture.mapping.toWorld(screen));
        this.events.stateChanged();
        break;

      case 'move': {
        const dx = world.x - gesture.start.x;
        const dy = world.y - gesture.start.y;
        if (!gesture.moved && Math.hypot(dx, dy) * this.view.scale < CLICK_SLOP) return;
        gesture.moved = true;
        this.store.transact(() => {
          for (const [id, original] of gesture.originals) {
            const object = this.store.get(id);
            if (!object) continue;
            if (object.type === 'connector') {
              this.store.patch(id, {
                x: original.x + dx,
                y: original.y + dy,
                x2: (original.x2 ?? original.x + original.w) + dx,
                y2: (original.y2 ?? original.y + original.h) + dy,
              });
            } else {
              this.store.patch(id, { x: original.x + dx, y: original.y + dy });
            }
          }
        });
        break;
      }

      case 'resize': {
        const next = resizeRotated(gesture.original, gesture.rotation, gesture.handle, world);
        this.store.patch(gesture.id, next);
        break;
      }

      case 'rotate': {
        const object = this.store.get(gesture.id);
        if (object)
          this.store.patch(gesture.id, { rotation: rotationToward(object, world, e.shiftKey) });
        break;
      }

      case 'endpoint':
        this.dragEndpoint(gesture, world);
        break;

      case 'marquee': {
        this.marquee = rectFromPoints(gesture.start, world);
        this.selection.clear();
        gesture.base.forEach((id) => this.selection.add(id));
        for (const object of this.store.objects()) {
          if (intersects(this.boundsFor(object), this.marquee)) this.selection.add(object.id);
        }
        this.events.stateChanged();
        break;
      }

      case 'draw':
        this.draftShape = { type: gesture.type, rect: rectFromPoints(gesture.start, world) };
        break;

      case 'connect': {
        const from = gesture.fromId ? this.store.get(gesture.fromId) : undefined;
        this.draftConnector = { from: from ? center(rectOf(from)) : gesture.start, to: world };
        const target = this.hitTest(world, ['connector']);
        this.connectTarget = target && target.id !== gesture.fromId ? target.id : null;
        break;
      }
    }
    this.invalidate();
  }

  /** Moves one end of the selected connector, attaching it to a shape if released over one. */
  private dragEndpoint(gesture: Extract<Gesture, { kind: 'endpoint' }>, world: Point): void {
    const connector = this.store.get(gesture.id);
    if (!connector) return;
    const other = gesture.end === 'a' ? connector.toId : connector.fromId;
    const target = this.hitTest(world, ['connector']);
    this.connectTarget = target && target.id !== other ? target.id : null;

    // Detach while dragging so the end follows the pointer; it re-attaches on release.
    if (gesture.end === 'a') this.store.patch(gesture.id, { x: world.x, y: world.y, fromId: '' });
    else this.store.patch(gesture.id, { x2: world.x, y2: world.y, toId: '' });
  }

  private finishEndpoint(gesture: Extract<Gesture, { kind: 'endpoint' }>): void {
    const connector = this.store.get(gesture.id);
    if (!connector) return;
    if (this.connectTarget) {
      const target = this.store.get(this.connectTarget);
      if (target) {
        const c = center(rectOf(target));
        if (gesture.end === 'a') {
          this.store.patch(gesture.id, { fromId: target.id, x: c.x, y: c.y });
        } else {
          this.store.patch(gesture.id, { toId: target.id, x2: c.x, y2: c.y });
        }
      }
    }
    const updated = this.store.get(gesture.id)!;
    const { a, b } = connectorEndpoints(updated, (id) => this.store.get(id));
    this.store.patch(gesture.id, { w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
  }

  private onPointerUp(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    if (this.pinching) {
      this.pinching = this.touches.size > 0;
      return;
    }
    const gesture = this.gesture;
    this.gesture = null;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    const world = this.view.toWorld(this.screenPoint(e));

    if (gesture?.kind === 'move' && gesture.moved) this.adoptIntoFrames(gesture);
    if (gesture?.kind === 'swipe' && !gesture.moved && e.type === 'pointerup') {
      this.selection.clear();
      if (gesture.hit) this.selection.add(gesture.hit);
    }
    if (gesture?.kind === 'draw') this.finishDraw(gesture, world);
    if (gesture?.kind === 'place' && e.type === 'pointerup') {
      this.createAt(gesture.type, gesture.at);
    }
    if (gesture?.kind === 'connect') this.finishConnect(gesture, world);
    if (gesture?.kind === 'endpoint') this.finishEndpoint(gesture);

    this.marquee = null;
    this.draftShape = null;
    this.draftConnector = null;
    this.connectTarget = null;
    this.store.stopCapturing();
    this.updateCursor(world, this.screenPoint(e));
    this.events.stateChanged();
    this.invalidate();
  }

  private onPointerLeave(): void {
    this.store.setCursor(null);
    if (this.hoverId) {
      this.hoverId = null;
      this.invalidate();
    }
  }

  private onDoubleClick(e: MouseEvent): void {
    if (!this.canEdit) return;
    const screen = this.screenPoint(e);
    if (this.inMinimap(screen)) return;
    const world = this.view.toWorld(screen);
    const hit = this.hitTest(world);
    if (hit && hit.type !== 'connector') this.startEditing(hit.id);
    else if (!hit) this.createAt('sticky', world);
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const screen = this.screenPoint(e);
    const isMouseWheel =
      e.deltaMode !== 0 ||
      (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));

    if (e.ctrlKey || e.metaKey || isMouseWheel) {
      const sensitivity = e.ctrlKey ? 0.01 : 0.0015;
      this.view.zoomAt(screen, Math.exp(-e.deltaY * sensitivity));
    } else {
      this.view.panBy(-e.deltaX, -e.deltaY);
    }
    this.events.stateChanged();
    this.invalidate();
  }

  // ---- keyboard -------------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    )
      return;
    const key = e.key.toLowerCase();
    const modifier = e.ctrlKey || e.metaKey;

    if (key === ' ') {
      this.spaceHeld = true;
      this.updateCursor();
      e.preventDefault();
      return;
    }
    if (modifier && key === 'z') {
      e.preventDefault();
      if (!this.canEdit) return;
      if (e.shiftKey) this.store.redo();
      else this.store.undo();
      this.pruneSelection();
      return;
    }
    if (modifier && key === 'y') {
      e.preventDefault();
      if (this.canEdit) this.store.redo();
      return;
    }
    if (modifier && key === 'a') {
      e.preventDefault();
      this.selectAll();
      return;
    }
    if (modifier && key === 'd') {
      e.preventDefault();
      this.duplicateSelection();
      return;
    }
    if (modifier) return;

    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      this.deleteSelection();
    } else if (key === 'escape') {
      this.selection.clear();
      this.setTool('select');
      this.invalidate();
    } else if (key === 'enter' && this.selection.size === 1) {
      this.startEditing([...this.selection][0]!);
    } else if (key.startsWith('arrow')) {
      e.preventDefault();
      this.nudge(key, e.shiftKey ? 10 : 1);
    } else if (key === '[' || key === ']') {
      this.rotateSelection((key === ']' ? 1 : -1) * (e.shiftKey ? 90 : 15));
    } else if (key === '+' || key === '=') {
      this.zoomBy(1.2);
    } else if (key === '-') {
      this.zoomBy(1 / 1.2);
    } else if (key === '0') {
      this.fitToContent();
    } else if (key === 'm') {
      this.toggleMinimap();
    } else if (TOOL_KEYS[key]) {
      this.setTool(TOOL_KEYS[key]!);
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (e.key === ' ') {
      this.spaceHeld = false;
      this.updateCursor();
    }
  }

  private nudge(key: string, step: number): void {
    if (!this.canEdit || this.selection.size === 0) return;
    const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
    const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
    this.store.transact(() => {
      for (const object of this.selectedObjects()) {
        if (object.type === 'connector') continue;
        this.store.patch(object.id, { x: object.x + dx, y: object.y + dy });
      }
    });
  }

  // ---- creating things ------------------------------------------------------

  /**
   * Adds a sticky note with this text in the first free spot near the middle of the screen,
   * and selects it. Each call is its own undo step.
   */
  addStickyNote(text: string, color: string = DEFAULT_STICKY_COLOR): string {
    const size = DEFAULT_SIZES.sticky!;
    const spot = nextNoteSpot(this.contentRects(), this.viewCenter(), size);
    this.store.stopCapturing();
    const object = this.store.create({ type: 'sticky', ...spot, ...size, text, color });
    this.selection.clear();
    this.selection.add(object.id);
    this.events.stateChanged();
    this.invalidate();
    return object.id;
  }

  private createAt(type: 'sticky' | 'text', world: Point): void {
    const size = DEFAULT_SIZES[type]!;
    this.store.stopCapturing();
    const object = this.store.create({
      type,
      x: world.x - size.w / 2,
      y: world.y - size.h / 2,
      w: size.w,
      h: size.h,
      text: '',
      ...(type === 'sticky' ? { color: DEFAULT_STICKY_COLOR } : {}),
    });
    this.tool = 'select';
    this.startEditing(object.id);
  }

  private finishDraw(gesture: Extract<Gesture, { kind: 'draw' }>, world: Point): void {
    const dragged = rectFromPoints(gesture.start, world);
    const tiny = dragged.w * this.view.scale < 8 && dragged.h * this.view.scale < 8;
    const size = DEFAULT_SIZES[gesture.type]!;
    const rect = tiny
      ? { x: gesture.start.x - size.w / 2, y: gesture.start.y - size.h / 2, ...size }
      : dragged;

    this.store.stopCapturing();
    const object = this.store.create({
      type: gesture.type,
      ...rect,
      text: '',
      ...(gesture.type === 'rect' || gesture.type === 'ellipse'
        ? { color: DEFAULT_SHAPE_COLOR }
        : {}),
    });
    this.tool = 'select';
    if (gesture.type === 'frame') this.startEditing(object.id);
    else {
      this.selection.clear();
      this.selection.add(object.id);
    }
  }

  private finishConnect(gesture: Extract<Gesture, { kind: 'connect' }>, world: Point): void {
    const target = this.hitTest(world, ['connector']);
    const toId = target && target.id !== gesture.fromId ? target.id : null;
    const from = gesture.fromId ? this.store.get(gesture.fromId) : undefined;
    const start = from ? center(rectOf(from)) : gesture.start;
    const end = toId ? center(rectOf(this.store.get(toId)!)) : world;

    // A click that went nowhere should not leave an invisible zero-length line behind.
    if (
      !gesture.fromId &&
      !toId &&
      Math.hypot(end.x - start.x, end.y - start.y) * this.view.scale < 12
    )
      return;
    if (gesture.fromId && !toId && Math.hypot(end.x - start.x, end.y - start.y) < 12) return;

    this.store.stopCapturing();
    const connector = this.store.create({
      type: 'connector',
      x: start.x,
      y: start.y,
      x2: end.x,
      y2: end.y,
      w: Math.abs(end.x - start.x),
      h: Math.abs(end.y - start.y),
      text: '',
      ...(gesture.fromId ? { fromId: gesture.fromId } : {}),
      ...(toId ? { toId } : {}),
    });
    this.tool = 'select';
    this.selection.clear();
    this.selection.add(connector.id);
  }

  // ---- hit testing and selection helpers -------------------------------------

  /** The draggable handle under a screen point, for the single selected object. */
  private handleAt(screen: Point): HandleHit | null {
    if (!this.canEdit || this.selection.size !== 1) return null;
    const object = this.store.get([...this.selection][0]!);
    if (!object) return null;
    const near = (p: Point, radius = HANDLE_RADIUS): boolean => {
      const s = this.view.toScreen(p);
      return Math.hypot(s.x - screen.x, s.y - screen.y) <= radius;
    };

    if (object.type === 'connector') {
      const { a, b } = connectorEndpoints(object, (id) => this.store.get(id));
      if (near(a)) return { kind: 'endpoint', end: 'a' };
      if (near(b)) return { kind: 'endpoint', end: 'b' };
      return null;
    }
    if (canRotate(object) && near(rotateKnobPosition(object, this.view.scale), 13)) {
      return { kind: 'rotate' };
    }
    for (const handle of HANDLE_NAMES) {
      if (near(rotatedHandlePosition(object, handle))) return { kind: 'resize', handle };
    }
    return null;
  }

  /** The topmost object under a world point, or null. `skip` filters out types. */
  hitTest(world: Point, skip: ObjectType[] = []): BoardObject | null {
    const tolerance = HIT_TOLERANCE / this.view.scale;
    const objects = this.store.objects();

    for (let i = objects.length - 1; i >= 0; i--) {
      const object = objects[i]!;
      if (object.type !== 'connector' || skip.includes('connector')) continue;
      const { a, b } = connectorEndpoints(object, (id) => this.store.get(id));
      if (distanceToSegment(world, a, b) <= tolerance) return object;
    }
    for (let i = objects.length - 1; i >= 0; i--) {
      const object = objects[i]!;
      if (object.type === 'connector') continue;
      if (this.hitsShape(object, toLocal(object, world), tolerance)) return object;
    }
    return null;
  }

  /** `p` is already in the object's own (unrotated) frame. */
  private hitsShape(object: BoardObject, p: Point, tolerance: number): boolean {
    if (object.type === 'frame') {
      // Only the title strip and the border are grabbable, so the inside of a frame
      // stays free for marquee selection and for clicking the notes placed on it.
      const header = { x: object.x, y: object.y, w: object.w, h: FRAME_HEADER };
      if (containsPoint(header, p)) return true;
      const outer = {
        x: object.x - tolerance,
        y: object.y - tolerance,
        w: object.w + tolerance * 2,
        h: object.h + tolerance * 2,
      };
      const inner = {
        x: object.x + tolerance,
        y: object.y + tolerance,
        w: object.w - tolerance * 2,
        h: object.h - tolerance * 2,
      };
      return containsPoint(outer, p) && !containsPoint(inner, p);
    }
    if (object.type === 'ellipse') {
      const cx = object.x + object.w / 2;
      const cy = object.y + object.h / 2;
      const rx = object.w / 2 || 1;
      const ry = object.h / 2 || 1;
      return ((p.x - cx) / rx) ** 2 + ((p.y - cy) / ry) ** 2 <= 1;
    }
    return containsPoint(rectOf(object), p);
  }

  private boundsFor(object: BoardObject): Rect {
    return object.type === 'connector' ? this.connectorBounds(object) : boundsOf(object);
  }

  private connectorBounds(object: BoardObject): Rect {
    const { a, b } = connectorEndpoints(object, (id) => this.store.get(id));
    return rectFromPoints(a, b);
  }

  /** What a drag should move: the selection, plus everything inside any selected frame. */
  private collectMovable(): Map<string, Original> {
    const ids = new Set(this.selection);
    for (const id of this.selection) {
      if (this.store.get(id)?.type !== 'frame') continue;
      for (const object of this.store.objects()) if (object.parentId === id) ids.add(object.id);
    }

    const originals = new Map<string, Original>();
    for (const id of ids) {
      const object = this.store.get(id);
      if (!object) continue;
      // A connector attached at both ends follows its shapes instead of being dragged itself.
      if (object.type === 'connector' && object.fromId && object.toId) continue;
      originals.set(id, { ...rectOf(object), x2: object.x2, y2: object.y2 });
    }
    return originals;
  }

  /** After a drag, record which frame each moved object now sits inside. */
  private adoptIntoFrames(gesture: Extract<Gesture, { kind: 'move' }>): void {
    const frames = this.store.objects().filter((o) => o.type === 'frame');
    this.store.transact(() => {
      for (const id of gesture.originals.keys()) {
        const object = this.store.get(id);
        if (!object || object.type === 'frame' || object.type === 'connector') continue;
        const middle = center(rectOf(object));
        const owner = [...frames].reverse().find((f) => containsPoint(rectOf(f), middle));
        // An empty string means "not in any frame" (patches cannot delete a field).
        if (owner?.id !== (object.parentId || undefined)) {
          this.store.patch(id, { parentId: owner?.id ?? '' });
        }
      }
    });
  }

  private pruneSelection(): void {
    for (const id of [...this.selection]) if (!this.store.get(id)) this.selection.delete(id);
    this.events.stateChanged();
  }

  // ---- minimap ----------------------------------------------------------------

  private inMinimap(screen: Point): boolean {
    if (!this.minimapOn || this.store.objects().length === 0 || this.width < 640) return false;
    return containsPoint(minimapRect(this.width, this.height), screen);
  }

  private currentMinimap(): MinimapMapping | null {
    const bounds = this.store
      .objects()
      .filter((o) => o.type !== 'connector')
      .map(boundsOf);
    return minimapMapping(
      bounds,
      this.view.visibleWorldRect(this.width, this.height),
      minimapRect(this.width, this.height),
    );
  }

  private centerViewOn(world: Point): void {
    this.view.x = world.x - this.width / 2 / this.view.scale;
    this.view.y = world.y - this.height / 2 / this.view.scale;
    this.invalidate();
  }

  // ---- rendering -------------------------------------------------------------

  private onStoreChange(): void {
    this.pruneSelection();
    if (this.editingId && !this.store.get(this.editingId)) this.editingId = null;
    this.invalidate();
  }

  invalidate(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      const animating = this.renderer.render(this.scene(), this.view, this.width, this.height);
      this.events.framePainted();
      if (animating) this.invalidate();
    });
  }

  private scene(): Scene {
    return {
      objects: this.store.objects(),
      lookup: (id) => this.store.get(id),
      selection: this.selection,
      editingId: this.editingId,
      hoverId: this.hoverId,
      marquee: this.marquee,
      draftShape: this.draftShape,
      draftConnector: this.draftConnector,
      connectTarget: this.connectTarget,
      presence: this.store.presence(),
      showHandles: this.canEdit && this.gesture?.kind !== 'move',
      showMinimap: this.minimapOn && this.width >= 640,
      theme: this.theme,
    };
  }

  private resize(): void {
    const parent = this.canvas.parentElement ?? this.canvas;
    const rect = parent.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.max(1, Math.floor(rect.width));
    this.height = Math.max(1, Math.floor(rect.height));
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.invalidate();
  }

  // ---- small utilities --------------------------------------------------------

  private screenPoint(e: MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private sendCursor(world: Point): void {
    const now = performance.now();
    if (now - this.lastCursorSent < 40) return;
    this.lastCursorSent = now;
    this.store.setCursor(world);
  }

  private updateHover(world: Point): void {
    const hit = this.tool === 'select' ? this.hitTest(world) : null;
    const id = hit && hit.type !== 'connector' ? hit.id : null;
    if (id !== this.hoverId) {
      this.hoverId = id;
      this.invalidate();
    }
  }

  private updateCursor(world?: Point, screen?: Point): void {
    let cursor = 'default';
    if (this.gesture?.kind === 'pan' || this.tool === 'hand' || this.spaceHeld) {
      cursor = this.gesture?.kind === 'pan' ? 'grabbing' : 'grab';
    } else if (this.gesture?.kind === 'rotate') {
      cursor = 'grabbing';
    } else if (
      this.canEdit &&
      ['sticky', 'rect', 'ellipse', 'text', 'frame', 'connector'].includes(this.tool)
    ) {
      cursor = 'crosshair';
    } else if (screen && this.inMinimap(screen)) {
      cursor = 'pointer';
    } else if (world && screen && this.canEdit) {
      const handle = this.handleAt(screen);
      if (handle?.kind === 'rotate') cursor = 'grab';
      else if (handle?.kind === 'endpoint') cursor = 'crosshair';
      else if (handle?.kind === 'resize') {
        cursor = handle.handle === 'nw' || handle.handle === 'se' ? 'nwse-resize' : 'nesw-resize';
      } else {
        const hit = this.hitTest(world);
        if (hit) cursor = this.selection.has(hit.id) ? 'move' : 'pointer';
      }
    }
    this.canvas.style.cursor = cursor;
  }

  private listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    this.cleanup.push(() => target.removeEventListener(type, handler, options));
  }

  private listenWindow<K extends keyof WindowEventMap>(
    type: K,
    handler: (e: WindowEventMap[K]) => void,
  ): void {
    window.addEventListener(type, handler);
    this.cleanup.push(() => window.removeEventListener(type, handler));
  }
}
