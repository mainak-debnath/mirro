import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
  type ElementRef,
  type OnDestroy,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { can, type AiJob, type AiRun, type CreateAiJobInput } from '@mirro/shared';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import type {
  Board,
  BoardComment,
  BoardMember,
  BoardVersion,
  Role,
  ShareLink,
} from '../../core/models';
import { BoardStore, type ConnectionStatus, type Presence } from '../../canvas/board-store';
import { applyAiResult } from '../../canvas/ai-apply';
import { FILL_COLORS as NOTE_COLORS } from '../../canvas/palette';
import { VoiceNotes, findRecognition, type VoiceHandlers } from '../../canvas/voice';
import { groupThreads } from './comment-threads';
import { FIRST_WORDS_MS, IdleStop, PAUSE_MS } from '../../canvas/voice-idle';
import {
  StreamingVoice,
  canStreamAudio,
  openBrowserMic,
  type SocketLike,
  CONNECTING_TEXT,
} from '../../canvas/voice-stream';
import {
  boardToSvg,
  canvasToBlob,
  downloadBlob,
  fileNameFor,
  renderBoardToCanvas,
} from '../../canvas/export';
import { jpegToPdf } from '../../canvas/pdf';
import { applyTemplate, templateById } from '../../canvas/templates';
import { LIGHT_THEME } from '../../canvas/theme';
import { CanvasController, type Tool } from '../../canvas/canvas-controller';
import { FILL_COLORS, colorForUser } from '../../canvas/palette';
import { NotificationBell } from '../notifications/notification-bell';

interface ToolDef {
  id: Tool;
  label: string;
  key: string;
  /** SVG path drawn in a 24x24 box. */
  path: string;
  needsEdit: boolean;
  /** Draws a divider before this tool. */
  groupStart?: boolean;
}

const TOOLS: readonly ToolDef[] = [
  { id: 'select', label: 'Select', key: 'V', path: 'M5 3l14 7-6 2-2 6z', needsEdit: false },
  {
    id: 'hand',
    label: 'Pan',
    key: 'H',
    path: 'M8 13V5.5a1.5 1.5 0 013 0V11M11 10.5v-6a1.5 1.5 0 013 0V11M14 10.5v-4a1.5 1.5 0 013 0V14M17 10.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1.4a6 6 0 01-4.9-2.5L4.7 14.2a1.5 1.5 0 012.3-1.9L8 13.5',
    needsEdit: false,
  },
  {
    id: 'sticky',
    label: 'Sticky note',
    key: 'S',
    path: 'M5 4h14v11l-5 5H5zM14 20v-5h5',
    needsEdit: true,
    groupStart: true,
  },
  { id: 'text', label: 'Text', key: 'T', path: 'M5 6h14M12 6v13M9 19h6', needsEdit: true },
  { id: 'rect', label: 'Rectangle', key: 'R', path: 'M4 6h16v12H4z', needsEdit: true },
  {
    id: 'ellipse',
    label: 'Ellipse',
    key: 'O',
    path: 'M3 12a9 6 0 1018 0 9 6 0 10-18 0',
    needsEdit: true,
  },
  {
    id: 'frame',
    label: 'Frame',
    key: 'F',
    path: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4',
    needsEdit: true,
  },
  {
    id: 'connector',
    label: 'Connector',
    key: 'C',
    path: 'M5 19L19 5M11 5h8v8',
    needsEdit: true,
    groupStart: true,
  },
];

/** Below this width the board uses the compact layout. Matches the media query in the CSS. */
const COMPACT_SCREEN = '(max-width: 900px)';

/** Tools that share one button on small screens. */
const SHAPE_TOOLS: readonly Tool[] = ['rect', 'ellipse', 'frame', 'connector'];

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Live',
  offline: 'Offline · changes are saved on this device',
  denied: 'No access',
};

/**
 * The whiteboard screen. Angular only provides the chrome here (toolbar, dialogs, status);
 * the canvas itself is drawn and driven by the framework-independent CanvasController.
 */
/** How long after it lands an AI result keeps its Undo button. */
const AI_UNDO_WINDOW_MS = 10 * 60_000;

@Component({
  selector: 'app-board-page',
  imports: [FormsModule, RouterLink, DatePipe, NgTemplateOutlet, NotificationBell],
  templateUrl: './board-page.html',
  styleUrl: './board-page.css',
})
export class BoardPage implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly themeService = inject(ThemeService);

  /** Bound from the `:boardId` route parameter. */
  readonly boardId = input.required<string>();

  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly editorRef = viewChild<ElementRef<HTMLTextAreaElement>>('editor');

  private store: BoardStore | null = null;
  private controller: CanvasController | null = null;
  private lastEditingId: string | null = null;

  readonly tools = TOOLS;
  readonly shapeTools = TOOLS.filter((t) => SHAPE_TOOLS.includes(t.id));
  /** Small screens only: the menu of extra actions, and the list of shapes. */
  readonly moreOpen = signal(false);
  readonly shapesOpen = signal(false);
  readonly colors = FILL_COLORS;

  readonly board = signal<Board | null>(null);
  readonly role = signal<Role | null>(null);
  readonly error = signal('');

  readonly status = signal<ConnectionStatus>('connecting');
  readonly ready = signal(false);
  readonly tool = signal<Tool>('select');
  readonly selectionSize = signal(0);
  readonly hasColorTarget = signal(false);
  readonly zoomPercent = signal(100);
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  readonly peers = signal<Presence[]>([]);
  readonly editing = signal(false);
  readonly objectCount = signal(0);
  readonly canRotateSelection = signal(false);
  readonly minimapOn = signal(true);
  /** Where the floating selection toolbar sits (screen pixels), or null when hidden. */
  readonly inspector = signal<{ x: number; y: number } | null>(null);

  readonly statusText = computed(() => STATUS_TEXT[this.status()]);
  readonly canEdit = computed(() => {
    const role = this.role();
    return role ? can(role, 'board:edit') : false;
  });
  readonly isOwner = computed(() => this.role() === 'owner');

  readonly canRestore = computed(() => {
    const role = this.role();
    return role ? can(role, 'board:restore') : false;
  });
  readonly canComment = computed(() => {
    const role = this.role();
    return role ? can(role, 'board:comment') : false;
  });
  readonly commentsOpen = signal(false);
  readonly comments = signal<BoardComment[]>([]);
  readonly commentDraft = signal('');
  readonly commentScope = signal<'object' | 'all'>('all');
  readonly selectedId = signal<string | null>(null);
  readonly commentBusy = signal(false);
  private commentTimer?: ReturnType<typeof setInterval>;

  /** Comments shown in the panel: the selected object's, or everything. */
  readonly visibleComments = computed(() => {
    const all = this.comments();
    const id = this.selectedId();
    return this.commentScope() === 'object' && id ? all.filter((c) => c.objectId === id) : all;
  });
  /** First comments with their replies underneath, oldest first. */
  readonly commentThreads = computed(() => groupThreads(this.visibleComments()));
  /** Threads still being discussed, and the ones marked resolved, which sit in their own group. */
  readonly openThreads = computed(() => this.commentThreads().filter((t) => !t.first.resolvedAt));
  readonly resolvedThreads = computed(() =>
    this.commentThreads().filter((t) => !!t.first.resolvedAt),
  );
  readonly resolvedOpen = signal(false);
  /** Open threads: replies belong to their first comment and are not counted again. */
  readonly openCommentCount = computed(
    () => this.comments().filter((c) => !c.parentId && !c.resolvedAt).length,
  );
  readonly selectedCommentCount = computed(() => {
    const id = this.selectedId();
    return id
      ? this.comments().filter((c) => !c.parentId && c.objectId === id && !c.resolvedAt).length
      : 0;
  });
  /** The comment being answered; the next post becomes a reply to it. */
  readonly replyingTo = signal<BoardComment | null>(null);
  /** People matching the @text being typed at the end of the draft. */
  readonly mentionChoices = computed(() => {
    const match = /@([^@\n]*)$/.exec(this.commentDraft());
    if (!match) return [];
    const query = match[1]!.toLowerCase();
    return this.members()
      .filter((m) => m.displayName.toLowerCase().includes(query))
      .slice(0, 5);
  });

  // ---- AI facilitator state ----
  readonly aiMenuOpen = signal(false);
  readonly exportMenuOpen = signal(false);
  readonly hasContent = signal(false);
  readonly aiPrompt = signal('');
  readonly aiJob = signal<AiJob | null>(null);
  /** The latest recent AI result on the board, which any editor may take back. */
  readonly undoableAiRun = signal<AiRun | null>(null);
  /** How many recent AI results are waiting to be taken back (the bar offers all at once). */
  readonly undoableAiCount = signal(0);
  /** Results whose bar was closed, so the bar stays away until a newer one arrives. */
  private readonly dismissedAiRuns = new Set<string>();
  private pendingAiRuns: AiRun[] = [];
  readonly aiNotice = signal('');
  /**
   * Voice notes. Preferred: stream the microphone to the transcription service through a token
   * from our server, which works in every modern browser. If the server has no key, or the
   * token cannot be had, the browser's own speech recognition is used where it exists.
   */
  private readonly voiceStreaming = signal(false);
  private readonly canStream = canStreamAudio();
  private readonly hasNativeVoice = findRecognition() !== null;
  readonly voiceMode = computed<'stream' | 'native' | 'none'>(() =>
    this.voiceStreaming() && this.canStream ? 'stream' : this.hasNativeVoice ? 'native' : 'none',
  );
  readonly listening = signal(false);
  readonly voiceCaption = signal('');
  private voice?: VoiceNotes;
  private streamVoice?: StreamingVoice;
  private voiceCount = 0;
  /** Stops the microphone by itself when the person goes quiet. */
  private readonly voiceIdle = new IdleStop(() => {
    if (!this.listening()) return;
    this.stopVoice();
    this.notify('Stopped listening because it went quiet. Click the mic to start again.', 5000);
  });

  readonly selectedNoteIds = signal<string[]>([]);
  /** Every selected object (shapes and arrows), used to review just part of a design. */
  readonly selectedAllIds = signal<string[]>([]);
  readonly aiBusy = computed(() => {
    const status = this.aiJob()?.status;
    return status === 'queued' || status === 'running';
  });
  private aiDismissTimer?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  readonly historyOpen = signal(false);
  readonly versions = signal<BoardVersion[]>([]);
  readonly versionLabel = signal('');
  readonly historyBusy = signal(false);
  readonly restoredId = signal<number | null>(null);

  readonly shareOpen = signal(false);
  readonly members = signal<BoardMember[]>([]);
  readonly shareRole = signal<ShareLink['role']>('editor');
  readonly shareUrl = signal('');
  readonly copied = signal(false);

  constructor() {
    afterNextRender(() => void this.init());
    // Keep the canvas colours in step with the app theme.
    effect(() => {
      // Read the signal first: if the controller does not exist yet, `?.` would skip the
      // read and the effect would never learn that the theme changed.
      const theme = this.themeService.theme();
      this.controller?.setTheme(theme);
    });
  }

  private async init(): Promise<void> {
    const user = this.auth.user();
    const token = this.auth.token();
    try {
      await this.auth.restore();
      const { board, role } = await firstValueFrom(this.api.getBoard(this.boardId()));
      this.board.set(board);
      this.role.set(role);
    } catch (error) {
      this.error.set(errorMessage(error));
      return;
    }
    firstValueFrom(this.api.getVoiceInfo(this.boardId()))
      .then((info) => this.voiceStreaming.set(info.streaming))
      .catch(() => undefined);

    const me = this.auth.user() ?? user;
    if (!me || !token) return;

    const wsProtocol = location.protocol === 'https:' ? 'wss' : 'ws';
    this.store = new BoardStore({
      boardId: this.boardId(),
      token,
      user: { id: me.id, name: me.displayName, color: colorForUser(me.id) },
      wsUrl: `${wsProtocol}://${location.host}/ws`,
    });
    this.controller = new CanvasController(this.canvasRef().nativeElement, this.store, {
      stateChanged: () => this.syncUi(),
      framePainted: () => {
        this.positionEditor();
        this.updateInspector();
      },
    });
    this.controller.canEdit = this.canEdit();
    // The minimap would cover too much of a small screen.
    if (window.matchMedia(COMPACT_SCREEN).matches) this.controller.toggleMinimap();
    this.controller.setTheme(this.themeService.theme());
    this.store.subscribe(() => this.syncUi());
    void this.openCommentsFromLink();
    this.store.onPresenceChange(() => this.peers.set(this.store?.presence() ?? []));

    // A handle for automated checks and for debugging in the browser console.
    (window as unknown as { __mirro: unknown }).__mirro = {
      objects: () => this.store?.objects() ?? [],
      status: () => this.store?.connectionStatus,
      selection: () => [...(this.controller?.selection ?? [])],
    };

    this.syncUi();
    // Show everything once the first content has arrived.
    const fitOnce = this.store.subscribe(() => {
      if (this.store?.isReady) {
        fitOnce();
        this.addTemplateFromLink();
        this.controller?.fitToContent();
      }
    });
  }

  /** A new board made from a template arrives as `?template=<id>`; fill it in once, then tidy the address. */
  private addTemplateFromLink(): void {
    const id = this.route.snapshot.queryParamMap.get('template');
    if (!id) return;
    void this.router.navigate([], {
      queryParams: { template: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    const template = templateById(id);
    const { store } = this;
    if (!template || !store || !this.canEdit() || store.objects().length > 0) return;
    applyTemplate(store, template, { x: 0, y: 0 });
  }

  // ---- toolbar actions -------------------------------------------------------

  isShape(tool: Tool): boolean {
    return SHAPE_TOOLS.includes(tool);
  }

  pick(tool: Tool): void {
    this.shapesOpen.set(false);
    this.controller?.setTool(tool);
  }

  undo(): void {
    this.store?.undo();
  }

  redo(): void {
    this.store?.redo();
  }

  zoomIn(): void {
    this.controller?.zoomBy(1.25);
  }

  zoomOut(): void {
    this.controller?.zoomBy(0.8);
  }

  fit(): void {
    this.controller?.fitToContent();
  }

  setColor(color: string): void {
    this.controller?.setSelectionColor(color);
  }

  deleteSelected(): void {
    this.controller?.deleteSelection();
  }

  rotate(degrees: number): void {
    this.controller?.rotateSelection(degrees);
  }

  toggleMinimap(): void {
    this.controller?.toggleMinimap();
    this.minimapOn.set(this.controller?.minimapOn ?? true);
  }

  /** Floats the selection toolbar just above whatever is selected, or below if there is no room. */
  private updateInspector(): void {
    const controller = this.controller;
    const rect = controller?.selectionScreenRect();
    if (!controller || !rect || this.editing() || !this.canEdit()) {
      if (this.inspector() !== null) this.inspector.set(null);
      return;
    }
    const canvas = this.canvasRef().nativeElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const x = Math.min(Math.max(rect.x + rect.w / 2, 190), width - 190);
    let y = rect.y - 92;
    if (y < 70) y = Math.min(rect.y + rect.h + 40, height - 150);

    const previous = this.inspector();
    if (previous && Math.abs(previous.x - x) < 0.5 && Math.abs(previous.y - y) < 0.5) return;
    this.inspector.set({ x, y });
  }

  // ---- text editing overlay --------------------------------------------------

  onEditorInput(event: Event): void {
    this.controller?.setEditingText((event.target as HTMLTextAreaElement).value);
  }

  onEditorBlur(): void {
    this.controller?.finishEditing();
  }

  onEditorKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      this.controller?.finishEditing();
      this.canvasRef().nativeElement.focus();
    }
  }

  /** Keeps the textarea exactly over the object being edited, at the current zoom. */
  private positionEditor(): void {
    const editor = this.editorRef()?.nativeElement;
    const rect = this.controller?.editRect();
    if (!editor || !rect) return;
    const { object, scale } = rect;
    const baseFont = object.type === 'text' ? 20 : object.type === 'frame' ? 15 : 16;
    const padding = (object.type === 'sticky' ? 12 : object.type === 'frame' ? 10 : 6) * scale;

    Object.assign(editor.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.w}px`,
      height: `${rect.h}px`,
      fontSize: `${baseFont * scale}px`,
      padding: `${padding}px`,
      background: object.type === 'sticky' ? (object.color ?? FILL_COLORS[0]) : 'var(--surface)',
      color: object.type === 'sticky' ? '#2b2f45' : 'var(--text)',
      transform: `rotate(${object.rotation ?? 0}deg)`,
      textAlign: object.type === 'rect' || object.type === 'ellipse' ? 'center' : 'left',
    });
  }

  // ---- title -----------------------------------------------------------------

  async rename(title: string): Promise<void> {
    const board = this.board();
    const trimmed = title.trim();
    if (!board || !trimmed || trimmed === board.title || !this.canEdit()) return;
    try {
      const { board: updated } = await firstValueFrom(this.api.renameBoard(board.id, trimmed));
      this.board.set(updated);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  // ---- AI facilitator -----------------------------------------------------------

  /** Saves the whole board as a picture, vector file or PDF. Always light, so it prints well. */
  async exportBoard(format: 'png' | 'svg' | 'pdf'): Promise<void> {
    this.exportMenuOpen.set(false);
    this.moreOpen.set(false);
    const objects = this.store?.objects() ?? [];
    const title = this.board()?.title ?? 'board';
    try {
      if (format === 'svg') {
        const svg = boardToSvg(objects, LIGHT_THEME);
        if (svg)
          downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), fileNameFor(title, 'svg'));
        return;
      }
      const canvas = renderBoardToCanvas(objects, LIGHT_THEME);
      if (!canvas) return;
      if (format === 'png') {
        const blob = await canvasToBlob(canvas, 'image/png');
        if (blob) downloadBlob(blob, fileNameFor(title, 'png'));
        return;
      }
      const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.92);
      if (!jpeg) return;
      const bytes = new Uint8Array(await jpeg.arrayBuffer());
      const pdf = jpegToPdf(bytes, canvas.width, canvas.height);
      downloadBlob(
        new Blob([pdf as BlobPart], { type: 'application/pdf' }),
        fileNameFor(title, 'pdf'),
      );
    } catch {
      this.aiNotice.set('Could not export this board. Try a smaller area or another format.');
      this.dismissAiNoticeSoon(8000);
    }
  }

  private voiceHandlers(): VoiceHandlers {
    return {
      onPhrase: (text) => {
        const color = NOTE_COLORS[this.voiceCount++ % NOTE_COLORS.length];
        this.controller?.addStickyNote(text, color);
        this.voiceIdle.arm(PAUSE_MS);
      },
      onInterim: (text) => {
        this.voiceCaption.set(text);
        if (text && text !== CONNECTING_TEXT) this.voiceIdle.arm(PAUSE_MS);
      },
      onListening: (on) => {
        this.listening.set(on);
        if (on) this.voiceIdle.arm(FIRST_WORDS_MS);
        else {
          this.voiceIdle.clear();
          this.voiceCaption.set('');
        }
      },
      onError: (message) => this.notify(message, 8000),
    };
  }

  private notify(message: string, ms: number): void {
    this.aiNotice.set(message);
    this.dismissAiNoticeSoon(ms);
  }

  /** Starts or stops listening; each finished phrase becomes a sticky note. */
  async toggleVoice(): Promise<void> {
    if (!this.controller || !this.canEdit() || this.voiceMode() === 'none') return;
    if (this.streamVoice?.listening || this.voice?.listening) return this.stopVoice();

    if (this.voiceMode() === 'stream') {
      this.streamVoice ??= new StreamingVoice(
        {
          getToken: async () => {
            try {
              return await firstValueFrom(this.api.getVoiceToken(this.boardId()));
            } catch (error) {
              if ((error as { status?: number }).status === 429) {
                this.notify('Too many voice sessions. Wait a minute and try again.', 8000);
              }
              throw error;
            }
          },
          openMic: openBrowserMic,
          openSocket: (url) => new WebSocket(url) as unknown as SocketLike,
        },
        this.voiceHandlers(),
      );
      const result = await this.streamVoice.start();
      if (result !== 'unavailable') return;
      if (!this.hasNativeVoice) {
        this.notify('Voice notes are unavailable right now. Try again in a moment.', 8000);
        return;
      }
    }
    this.startNativeVoice();
  }

  private stopVoice(): void {
    if (this.streamVoice?.listening) this.streamVoice.stop();
    if (this.voice?.listening) this.voice.stop();
  }

  private startNativeVoice(): void {
    const Ctor = findRecognition();
    if (!Ctor) return;
    this.voice ??= new VoiceNotes(Ctor, this.voiceHandlers(), navigator.language || 'en-US');
    this.voice.start();
  }

  toggleAiMenu(): void {
    this.aiMenuOpen.update((open) => !open);
  }

  async runAi(kind: CreateAiJobInput['kind']): Promise<void> {
    if (this.aiBusy()) return;
    let request: CreateAiJobInput;
    if (kind === 'cluster') request = { kind, objectIds: this.selectedNoteIds() };
    else if (kind === 'diagram') request = { kind, prompt: this.aiPrompt().trim() };
    else if (kind === 'critique') {
      // Two or more selected objects means "review just these"; otherwise review the whole board.
      const picked = this.selectedAllIds();
      request = picked.length >= 2 ? { kind, objectIds: picked } : { kind };
    } else request = { kind };

    this.aiMenuOpen.set(false);
    this.moreOpen.set(false);
    this.aiNotice.set('');
    clearTimeout(this.aiDismissTimer);
    try {
      const { job } = await firstValueFrom(this.api.createAiJob(this.boardId(), request));
      this.aiJob.set(job);
      await this.followAiJob(job.id);
    } catch (error) {
      this.aiJob.set(null);
      this.aiNotice.set(errorMessage(error));
      this.dismissAiNoticeSoon(8000);
    }
  }

  /** Checks on the job every moment until the worker is done, then puts the result on the board. */
  private async followAiJob(jobId: string): Promise<void> {
    const deadline = Date.now() + 3 * 60_000;
    while (!this.destroyed && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const { job } = await firstValueFrom(this.api.getAiJob(this.boardId(), jobId));
      this.aiJob.set(job);
      if (job.status === 'failed') {
        this.aiJob.set(null);
        this.aiNotice.set(job.error ?? 'The facilitator could not finish');
        return this.dismissAiNoticeSoon(8000);
      }
      if (job.status === 'done') return this.finishAiJob(job);
    }
    this.aiJob.set(null);
    if (!this.destroyed) {
      this.aiNotice.set('The facilitator is taking too long. Please try again.');
      this.dismissAiNoticeSoon(8000);
    }
  }

  private finishAiJob(job: AiJob): void {
    const { store, controller } = this;
    this.aiJob.set(null);
    if (job.kind === 'critique') {
      // The server already wrote the review as comments; show them.
      const count = (job.result as { comments: unknown[] }).comments.length;
      void this.openComments('all');
      this.aiNotice.set(`Added ${count} review comments. Open the panel to read them.`);
      return this.dismissAiNoticeSoon(7000);
    }
    if (!store || !controller) return;
    const touched = applyAiResult(
      store,
      job,
      controller.viewCenter(),
      controller.contentRects(),
      this.auth.user()?.displayName ?? 'Someone',
    );
    controller.selectIds(touched);
    controller.revealObjects(touched);
    this.aiNotice.set(`Added ${touched.length} objects. Ctrl+Z undoes it, or use Undo AI result.`);
    this.dismissAiNoticeSoon(7000);
  }

  /** Takes the latest AI result off the board, even when somebody else asked for it. */
  undoAiResult(): void {
    const run = this.undoableAiRun();
    if (!run || !this.store || !this.canEdit()) return;
    this.store.undoAiRun(run);
    this.controller?.selectIds([]);
    this.syncUi();
  }

  /** Takes every recent AI result off in one step, so one Ctrl+Z brings them all back. */
  undoAllAiResults(): void {
    if (!this.store || !this.canEdit() || this.pendingAiRuns.length === 0) return;
    this.store.undoAiRuns(this.pendingAiRuns);
    this.controller?.selectIds([]);
    this.syncUi();
  }

  /** Closes the bar. It comes back when the AI adds something new. */
  dismissAiUndo(): void {
    for (const run of this.pendingAiRuns) this.dismissedAiRuns.add(run.id);
    this.syncUi();
  }

  /** Words for the bar: who asked for what. */
  aiRunLabel(run: AiRun): string {
    const what =
      run.kind === 'cluster' ? 'grouping' : run.kind === 'diagram' ? 'diagram' : 'summary';
    return `AI ${what} added by ${run.by || 'someone'}`;
  }

  private dismissAiNoticeSoon(ms: number): void {
    clearTimeout(this.aiDismissTimer);
    this.aiDismissTimer = setTimeout(() => this.aiNotice.set(''), ms);
  }

  // ---- comments ---------------------------------------------------------------

  async openComments(scope: 'object' | 'all' = 'all'): Promise<void> {
    this.moreOpen.set(false);
    this.commentScope.set(scope === 'object' && this.selectedId() ? 'object' : 'all');
    this.commentsOpen.set(true);
    if (this.members().length === 0) await this.loadMembers();
    await this.loadComments();
    clearInterval(this.commentTimer);
    // Comments live in the database rather than the realtime document, so check for new ones.
    this.commentTimer = setInterval(() => void this.loadComments(), 4000);
  }

  closeComments(): void {
    this.commentsOpen.set(false);
    clearInterval(this.commentTimer);
  }

  /** A notification links here with ?comments=<object id> (or "all"). */
  private async openCommentsFromLink(): Promise<void> {
    const target = this.route.snapshot.queryParamMap.get('comments');
    if (!target) return;
    await this.openComments('all');
    if (target !== 'all') setTimeout(() => this.controller?.focusObject(target), 600);
  }

  async loadComments(): Promise<void> {
    try {
      this.comments.set((await firstValueFrom(this.api.listComments(this.boardId()))).comments);
      const answering = this.replyingTo();
      if (answering && !this.comments().some((c) => c.id === answering.id))
        this.replyingTo.set(null);
    } catch {
      // The next poll will try again.
    }
  }

  async postComment(): Promise<void> {
    const body = this.commentDraft().trim();
    if (!body || this.commentBusy()) return;
    this.commentBusy.set(true);
    try {
      const reply = this.replyingTo();
      const objectId = this.commentScope() === 'object' ? this.selectedId() : null;
      await firstValueFrom(this.api.addComment(this.boardId(), body, objectId, reply?.id));
      this.commentDraft.set('');
      this.replyingTo.set(null);
      await this.loadComments();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.commentBusy.set(false);
    }
  }

  startReply(comment: BoardComment): void {
    this.replyingTo.set(comment);
  }

  cancelReply(): void {
    this.replyingTo.set(null);
  }

  async toggleResolved(comment: BoardComment): Promise<void> {
    try {
      await firstValueFrom(
        this.api.resolveComment(this.boardId(), comment.id, !comment.resolvedAt),
      );
      await this.loadComments();
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  canDeleteComment(comment: BoardComment): boolean {
    return comment.authorId === this.auth.user()?.id || this.isOwner();
  }

  async deleteComment(comment: BoardComment): Promise<void> {
    if (this.replyingTo()?.id === comment.id) this.replyingTo.set(null);
    try {
      await firstValueFrom(this.api.deleteComment(this.boardId(), comment.id));
      await this.loadComments();
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  /** Jumps to the object a comment is about. */
  showCommentTarget(comment: BoardComment): void {
    if (comment.objectId) this.controller?.focusObject(comment.objectId);
  }

  insertMention(member: BoardMember): void {
    this.commentDraft.update((text) => text.replace(/@([^@\n]*)$/, `@${member.displayName} `));
  }

  /** Splits a comment into plain and @mention pieces so mentions can be highlighted. */
  commentParts(body: string): { text: string; mention: boolean }[] {
    const names = this.members()
      .map((m) => m.displayName)
      .sort((a, b) => b.length - a.length)
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (names.length === 0) return [{ text: body, mention: false }];
    // One capture group, so split() returns plain text at even positions and mentions at odd ones.
    const pattern = new RegExp(`(@(?:${names.join('|')}))(?![\\p{L}\\p{N}_])`, 'iu');
    return body
      .split(pattern)
      .map((text, index) => ({ text, mention: index % 2 === 1 }))
      .filter((part) => part.text !== '');
  }

  // ---- version history ---------------------------------------------------------

  async openHistory(): Promise<void> {
    this.moreOpen.set(false);
    this.historyOpen.set(true);
    this.restoredId.set(null);
    await this.loadVersions();
  }

  closeHistory(): void {
    this.historyOpen.set(false);
  }

  private async loadVersions(): Promise<void> {
    try {
      const { versions } = await firstValueFrom(this.api.listVersions(this.boardId()));
      this.versions.set(versions);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  async saveVersion(): Promise<void> {
    this.historyBusy.set(true);
    try {
      await firstValueFrom(this.api.saveVersion(this.boardId(), this.versionLabel()));
      this.versionLabel.set('');
      await this.loadVersions();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.historyBusy.set(false);
    }
  }

  async restoreVersion(version: BoardVersion): Promise<void> {
    if (
      !confirm(
        `Restore “${version.label}”? Everyone's canvas will change. The current board is kept as “Before restore”.`,
      )
    )
      return;
    this.historyBusy.set(true);
    try {
      await firstValueFrom(this.api.restoreVersion(this.boardId(), version.id));
      this.restoredId.set(version.id);
      await this.loadVersions();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.historyBusy.set(false);
    }
  }

  // ---- sharing ---------------------------------------------------------------

  async openShare(): Promise<void> {
    this.shareOpen.set(true);
    this.shareUrl.set('');
    this.copied.set(false);
    await this.loadMembers();
  }

  closeShare(): void {
    this.shareOpen.set(false);
  }

  async createLink(): Promise<void> {
    try {
      const { link } = await firstValueFrom(
        this.api.createShareLink(this.boardId(), this.shareRole()),
      );
      this.shareUrl.set(`${location.origin}/join/${link.token}`);
      this.copied.set(false);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  async copyLink(): Promise<void> {
    await navigator.clipboard.writeText(this.shareUrl());
    this.copied.set(true);
  }

  async changeRole(member: BoardMember, role: Role): Promise<void> {
    try {
      await firstValueFrom(this.api.setMemberRole(this.boardId(), member.userId, role));
    } catch (error) {
      this.error.set(errorMessage(error));
    }
    await this.loadMembers();
  }

  private async loadMembers(): Promise<void> {
    try {
      this.members.set((await firstValueFrom(this.api.listMembers(this.boardId()))).members);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  // ---- keeping signals in step with the engine --------------------------------

  private syncUi(): void {
    const { store, controller } = this;
    if (!store || !controller) return;

    this.status.set(store.connectionStatus);
    this.ready.set(store.isReady);
    this.tool.set(controller.tool);
    this.selectionSize.set(controller.selection.size);
    this.hasContent.set(store.objects().length > 0);
    this.selectedAllIds.set(controller.selectedObjects().map((o) => o.id));
    this.selectedNoteIds.set(
      controller
        .selectedObjects()
        .filter((o) => o.type === 'sticky' && o.text.trim())
        .map((o) => o.id),
    );
    this.selectedId.set(
      controller.selection.size === 1 ? ([...controller.selection][0] ?? null) : null,
    );
    this.zoomPercent.set(Math.round(controller.view.scale * 100));
    this.pendingAiRuns = store
      .undoableAiRuns(AI_UNDO_WINDOW_MS)
      .filter((run) => !this.dismissedAiRuns.has(run.id));
    this.undoableAiRun.set(this.pendingAiRuns[0] ?? null);
    this.undoableAiCount.set(this.pendingAiRuns.length);
    this.canUndo.set(store.canUndo);
    this.canRedo.set(store.canRedo);
    this.peers.set(store.presence());
    this.objectCount.set(store.objects().length);
    this.canRotateSelection.set(controller.canRotateSelection());
    this.minimapOn.set(controller.minimapOn);
    this.hasColorTarget.set(
      controller
        .selectedObjects()
        .some((o) => o.type === 'sticky' || o.type === 'rect' || o.type === 'ellipse'),
    );

    const editingId = controller.editingId;
    this.editing.set(editingId !== null);
    if (editingId !== this.lastEditingId) {
      this.lastEditingId = editingId;
      if (editingId) this.focusEditor(editingId);
      else {
        const editor = this.editorRef()?.nativeElement;
        if (editor) editor.value = '';
      }
    }
  }

  private focusEditor(objectId: string): void {
    const editor = this.editorRef()?.nativeElement;
    const object = this.store?.get(objectId);
    if (!editor || !object) return;
    editor.value = object.text;
    this.positionEditor();
    const focus = (): void => {
      editor.focus();
      editor.setSelectionRange(editor.value.length, editor.value.length);
    };
    focus();
    // The browser moves focus to the clicked canvas right after a mouse press; take it back.
    requestAnimationFrame(() => {
      if (this.controller?.editingId === objectId && document.activeElement !== editor) focus();
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.aiDismissTimer);
    clearInterval(this.commentTimer);
    this.voice?.stop();
    this.streamVoice?.stop();
    this.controller?.destroy();
    this.store?.destroy();
    delete (window as unknown as { __mirro?: unknown }).__mirro;
  }
}
