import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';

interface Question {
  q: string;
  a: string;
}

interface Step {
  title: string;
  text: string;
}

/** The public front door: what Mirro is, how it works, and a way in. */
@Component({
  selector: 'app-landing-page',
  imports: [RouterLink],
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.css',
})
export class LandingPage {
  readonly themeService = inject(ThemeService);
  readonly auth = inject(AuthService);
  readonly year = new Date().getFullYear();

  readonly steps: Step[] = [
    {
      title: 'Start a board',
      text: 'Create a blank canvas or begin from a template such as a retrospective, a kanban or a SWOT.',
    },
    {
      title: 'Invite your team',
      text: 'Share a link and choose what people can do: edit, comment or just look.',
    },
    {
      title: 'Think together',
      text: 'Add notes, shapes and diagrams at the same time. Ask the AI facilitator to tidy up when it gets busy.',
    },
  ];

  readonly extras = [
    'Sticky notes, shapes, text and connectors',
    'Frames to group ideas',
    'Export as PNG, SVG or PDF',
    'Starter templates',
    'Light and dark themes',
    'Undo and redo that is yours alone',
  ];

  readonly questions: Question[] = [
    {
      q: 'Do I need an account?',
      a: 'Yes, a free one: it keeps your boards yours and lets you choose exactly who can see or edit each one.',
    },
    {
      q: 'What happens if two people edit the same thing?',
      a: 'Mirro uses a CRDT, a data structure built for this. Edits made at the same time are merged automatically and every screen ends up identical, with no one losing work.',
    },
    {
      q: 'Does it really work offline?',
      a: 'Yes. Edits are saved on your device and sent when you reconnect. If others changed the board meanwhile, both sets of changes are kept.',
    },
    {
      q: 'What can the AI facilitator do?',
      a: 'It groups selected sticky notes into labelled themes, draws a diagram from a description, and summarises the board with action items. It works in the background, and what it adds is an ordinary edit you can undo with one Ctrl+Z.',
    },
    {
      q: 'Can I take my board with me?',
      a: 'Export the whole board as a PNG, an SVG or a PDF from the board menu.',
    },
    {
      q: 'Is it open source?',
      a: 'Yes. The code is on GitHub, including how the realtime sync and the AI worker are built.',
    },
  ];
}
