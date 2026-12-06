let context: AudioContext | undefined;

export function unlockAudio(): void {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
  } catch {
    // Audio is optional until the browser allows playback.
  }
}

export function playNotificationSound(tone: "success" | "danger" | "info" = "info"): void {
  try {
    unlockAudio();
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(tone === "danger" ? 520 : 720, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(
      tone === "danger" ? 340 : 980,
      context.currentTime + 0.16
    );
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.25);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.26);
  } catch {
    // Audio is optional until the user interacts with the page.
  }
}
