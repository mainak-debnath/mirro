import { describe, expect, it } from 'vitest';
import { findMentions } from './mentions.js';

const people = [
  { userId: '1', displayName: 'Ann' },
  { userId: '2', displayName: 'Ann Lee' },
  { userId: '3', displayName: 'Bob' },
];
const ids = (body: string) =>
  findMentions(body, people)
    .map((p) => p.userId)
    .sort();

describe('findMentions', () => {
  it('finds a mentioned person, ignoring case', () => {
    expect(ids('hey @bob can you look?')).toEqual(['3']);
  });

  it('prefers the longest matching name', () => {
    expect(ids('@Ann Lee please review')).toEqual(['2']);
    expect(ids('@Ann please review')).toEqual(['1']);
  });

  it('requires the name to end at a word boundary', () => {
    expect(ids('@Annabel is not here')).toEqual([]);
    expect(ids('thanks @Bob.')).toEqual(['3']);
  });

  it('finds several people once each and ignores plain text', () => {
    expect(ids('@Bob and @Ann, also @Bob again')).toEqual(['1', '3']);
    expect(ids('mail bob@example.com')).toEqual([]);
  });
});
