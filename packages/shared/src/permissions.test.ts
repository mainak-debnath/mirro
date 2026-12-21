import { describe, expect, it } from 'vitest';
import { ACTIONS, can, isRole, ROLES } from './permissions.js';

describe('can', () => {
  it('lets every role read', () => {
    for (const role of ROLES) expect(can(role, 'board:read')).toBe(true);
  });

  it('only lets owners and editors edit the canvas', () => {
    expect(can('owner', 'board:edit')).toBe(true);
    expect(can('editor', 'board:edit')).toBe(true);
    expect(can('commenter', 'board:edit')).toBe(false);
    expect(can('viewer', 'board:edit')).toBe(false);
  });

  it('lets commenters comment but viewers not', () => {
    expect(can('commenter', 'board:comment')).toBe(true);
    expect(can('viewer', 'board:comment')).toBe(false);
  });

  it('reserves sharing and deleting for owners', () => {
    for (const role of ['editor', 'commenter', 'viewer'] as const) {
      expect(can(role, 'board:share')).toBe(false);
      expect(can(role, 'board:delete')).toBe(false);
    }
    expect(can('owner', 'board:share')).toBe(true);
    expect(can('owner', 'board:delete')).toBe(true);
  });

  it('grants owners every action', () => {
    for (const action of ACTIONS) expect(can('owner', action)).toBe(true);
  });
});

describe('isRole', () => {
  it('accepts known roles and rejects everything else', () => {
    expect(isRole('editor')).toBe(true);
    expect(isRole('admin')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});
