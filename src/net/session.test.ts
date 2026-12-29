import { describe, expect, it } from 'vitest';
import { clearResume, clearSession, loadResume, loadTabSession, saveSession } from './session';

const fake = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('session storage', () => {
  it('keeps the token per tab and mirrors it as a resume entry', () => {
    const tab = fake();
    const local = fake();
    saveSession({ code: 'ABC234', token: 't1' }, tab, local);
    expect(loadTabSession(tab)).toEqual({ code: 'ABC234', token: 't1' });
    expect(loadResume(local)).toEqual({ code: 'ABC234', token: 't1' });
  });
  it('another tab with its own sessionStorage does not see this tab\'s session', () => {
    const local = fake();
    saveSession({ code: 'ABC234', token: 't1' }, fake(), local);
    expect(loadTabSession(fake())).toBeNull();
    expect(loadResume(local)).not.toBeNull(); // offered only as an explicit Rejoin
  });
  it('clearing removes the tab session and the matching resume entry', () => {
    const tab = fake();
    const local = fake();
    saveSession({ code: 'ABC234', token: 't1' }, tab, local);
    clearSession(tab, local);
    expect(loadTabSession(tab)).toBeNull();
    expect(loadResume(local)).toBeNull();
  });
  it('clearing in a tab without a session keeps another room\'s resume entry only when unrelated', () => {
    const local = fake();
    saveSession({ code: 'AAAAAA', token: 'x' }, fake(), local);
    const tab = fake();
    saveSession({ code: 'BBBBBB', token: 'y' }, tab, fake());
    clearSession(tab, local);
    expect(loadResume(local)).toEqual({ code: 'AAAAAA', token: 'x' });
  });
  it('remembers the player name for the Rejoin button', () => {
    const local = fake();
    saveSession({ code: 'ABC234', token: 't1', name: 'Ben' }, fake(), local);
    expect(loadResume(local)).toEqual({ code: 'ABC234', token: 't1', name: 'Ben' });
  });
  it('ignores corrupt data', () => {
    const tab = fake();
    tab.setItem('ludo.session.v1', '{nope');
    expect(loadTabSession(tab)).toBeNull();
    const local = fake();
    local.setItem('ludo.resume.v1', JSON.stringify({ code: 1 }));
    expect(loadResume(local)).toBeNull();
    clearResume(local);
  });
});
