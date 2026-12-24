import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { errorCode, errorMessage } from './api.service';

const failure = (status: number, body: unknown = null) =>
  new HttpErrorResponse({ status, error: body });

describe('errorMessage', () => {
  it('uses the message the server sent', () => {
    const error = failure(401, {
      error: { code: 'wrong_password', message: 'That password is not right' },
    });
    expect(errorMessage(error)).toBe('That password is not right');
    expect(errorCode(error)).toBe('wrong_password');
  });

  it('explains a server that cannot be reached, or is waking up', () => {
    expect(errorMessage(failure(0))).toMatch(/internet connection/);
    for (const status of [502, 503, 504]) {
      expect(errorMessage(failure(status))).toMatch(/waking up/);
    }
  });

  it('has a clear line for too many tries and for anything else', () => {
    expect(errorMessage(failure(429))).toMatch(/Too many tries/);
    expect(errorMessage(failure(500))).toMatch(/our side/);
    expect(errorMessage(new Error('boom'))).toMatch(/our side/);
  });

  it('has no code for errors that are not from the server', () => {
    expect(errorCode(new Error('boom'))).toBeNull();
    expect(errorCode(failure(503))).toBeNull();
  });
});
