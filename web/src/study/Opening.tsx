import { useEffect, useRef, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import type { TeamWay } from './Join';
import { motionAllowed } from './motion';
import type { SignedIn } from './Researcher';
import type { OpeningScene } from './openingScene';
import './opening.css';

const seenKey = 'baton.opened';

/** Shown once in each tab: somebody who comes back to the first page is there to work. */
export function openingSeen() {
  try {
    return sessionStorage.getItem(seenKey) !== null;
  } catch {
    return true;
  }
}

interface OpeningProps {
  onStart: () => void;
  /** The short way for the research team; missing where nobody signs in. */
  onTeam?: (way: TeamWay) => void;
  /** On the web somebody new can register. */
  registers?: boolean;
  /** Somebody of the research team is still signed in on this computer. */
  signedIn?: SignedIn;
  onSignOut?: () => void;
}

/** The first thing on /study. The words and buttons are there at once; the film arrives behind them, or not at all. */
export function Opening({ onStart, onTeam, registers, signedIn, onSignOut }: OpeningProps) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<OpeningScene | null>(null);
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let gone = false;
    // Its own file: a nurse who continues a session never downloads it.
    void Promise.all([import('./openingScene'), document.fonts?.load("800 118px 'Archivo Variable'")])
      .then(([{ startOpening }]) => {
        if (!gone && canvas.current) {
          scene.current = startOpening(canvas.current, motionAllowed(), () => setReady(true));
        }
      })
      .catch(() => undefined); // no WebGL: the blue page with its words stays
    return () => {
      gone = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  const go = async (next: () => void) => {
    if (leaving) {
      return;
    }
    setLeaving(true);
    try {
      sessionStorage.setItem(seenKey, '1');
    } catch {
      // without storage it shows again next time
    }
    await scene.current?.leave();
    next();
  };

  return (
    <section className="opening" data-ready={ready || undefined} data-leaving={leaving || undefined} aria-labelledby="opening-title">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="opening-words">
        <h1 id="opening-title">{t.appName}</h1>
        <p className="opening-line">{text.openingLine}</p>
        {signedIn && <p className="opening-who">{signedIn.online ? text.openingWho(signedIn.name || text.visitAdmin) : text.openingOpen}</p>}
        <div className="opening-actions">
          <button type="button" className="btn opening-go" onClick={() => void go(onStart)}>
            {signedIn ? text.openingOn : text.joinGo}
          </button>
          {onTeam && (
            <button type="button" className="btn opening-team" onClick={() => void go(() => onTeam('sign-in'))}>
              {text.signInLink}
            </button>
          )}
          {signedIn && (
            <button type="button" className="btn opening-team" onClick={onSignOut}>
              {signedIn.online ? text.signOut : text.lock}
            </button>
          )}
          {onTeam && registers && (
            <button type="button" className="btn opening-team" onClick={() => void go(() => onTeam('register'))}>
              {text.registerGo}
            </button>
          )}
        </div>
      </div>
      <p className="opening-notice">{t.studyNotice}</p>
    </section>
  );
}
