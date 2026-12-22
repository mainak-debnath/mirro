import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

interface Feature {
  title: string;
  text: string;
  tone: 'lilac' | 'peach' | 'mint' | 'butter' | 'sky' | 'rose';
  icon: string;
  /** How many of the grid's six columns the card takes. */
  span: 2 | 3 | 4;
}

interface Question {
  q: string;
  a: string;
}

/** The public front door: what Mirro is, why it is different, and a way in. */
@Component({
  selector: 'app-landing-page',
  imports: [RouterLink],
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.css',
})
export class LandingPage {
  readonly year = new Date().getFullYear();

  readonly ticker = [
    'Live cursors',
    'Works offline',
    'AI facilitator',
    'Version history',
    'Comments and mentions',
    'Roles and share links',
    'Export PNG, SVG, PDF',
    'Templates',
    'Undo that is yours',
  ];

  readonly features: Feature[] = [
    {
      title: 'Everyone, live',
      text: 'See cursors and names move in real time. Ten people can edit the same board and nobody overwrites anybody.',
      span: 4,
      tone: 'lilac',
      icon: 'M12 3a4 4 0 110 8 4 4 0 010-8zM4 20a8 8 0 0116 0',
    },
    {
      title: 'Offline is fine',
      text: 'Lose your connection mid-thought. Keep working. Everything merges when you are back.',
      span: 2,
      tone: 'peach',
      icon: 'M2 8.5a15 15 0 0120 0M5 12a10 10 0 0114 0M8.5 15.5a5 5 0 017 0M12 19h.01',
    },
    {
      title: 'The right access',
      text: 'Owners, editors, commenters and viewers, enforced on the server, with share links for each.',
      span: 2,
      tone: 'butter',
      icon: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM9 12l2 2 4-4',
    },
    {
      title: 'An AI that edits the board',
      text: 'Group notes into themes, turn a sentence into a diagram, or summarise the session. The result is a normal edit you can undo.',
      span: 4,
      tone: 'mint',
      icon: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z',
    },
    {
      title: 'Go back in time',
      text: 'Every board keeps its history. Save a version, compare, and restore without losing the way forward.',
      span: 3,
      tone: 'sky',
      icon: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 2',
    },
    {
      title: 'Talk on the canvas',
      text: 'Comment on any object, mention a teammate, and they get a notification that opens right there.',
      span: 3,
      tone: 'rose',
      icon: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
    },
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
