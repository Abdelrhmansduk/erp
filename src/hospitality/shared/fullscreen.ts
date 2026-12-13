/**
 * Cross-browser Fullscreen API helper (Baseline + Safari/WebKit fallback + CSS viewport lock).
 */
import { useCallback, useEffect, useState } from 'react';

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

let pseudoFullscreen = false;
const pseudoListeners = new Set<() => void>();

export function isDocumentFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement || pseudoFullscreen);
}

export async function toggleDocumentFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitDocument;
  const root = document.documentElement as WebkitElement;

  if (doc.fullscreenElement || doc.webkitFullscreenElement) {
    try {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
    } catch {
      // ignore
    }
    pseudoFullscreen = false;
    root.classList.remove('hosp-pseudo-fullscreen');
    pseudoListeners.forEach(fn => fn());
    return false;
  }

  if (pseudoFullscreen) {
    pseudoFullscreen = false;
    root.classList.remove('hosp-pseudo-fullscreen');
    pseudoListeners.forEach(fn => fn());
    return false;
  }

  try {
    if (root.requestFullscreen) {
      await root.requestFullscreen();
      return true;
    }
    if (root.webkitRequestFullscreen) {
      await root.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Fallback below for iOS Safari / restricted WebViews
  }

  pseudoFullscreen = true;
  root.classList.add('hosp-pseudo-fullscreen');
  window.scrollTo(0, 1);
  pseudoListeners.forEach(fn => fn());
  return true;
}

export function useFullscreenState(): { isFullscreen: boolean; toggleFullscreen: () => void } {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isDocumentFullscreen());

  useEffect(() => {
    const sync = () => setIsFullscreen(isDocumentFullscreen());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    pseudoListeners.add(sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
      pseudoListeners.delete(sync);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    void toggleDocumentFullscreen();
  }, []);

  return { isFullscreen, toggleFullscreen };
}
