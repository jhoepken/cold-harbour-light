/** Spoken prompts via the Web Speech API (letters for the familiarity lesson). */

const MAX_SPEAK_MS = 3000;

export function voiceAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/**
 * Speak `text`; resolves when done (or after a timeout, or immediately without speech
 * support), so a lesson never stalls on a missing voice.
 */
export function speak(text: string, volume = 1): Promise<void> {
  if (!voiceAvailable()) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.9;
    u.volume = Math.max(0, Math.min(1, volume));
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, MAX_SPEAK_MS);
    u.onend = done;
    u.onerror = done;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking(): void {
  if (voiceAvailable()) window.speechSynthesis.cancel();
}
