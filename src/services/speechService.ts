import { appPreferencesStore } from "@/state/appPreferencesStore";

export function speak(text: string): void {
  const speaker = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  if (voices.length) {
    const voiceId = +appPreferencesStore.getState().speakerVoice;
    speaker.voice = voices[voiceId];
  }
  speechSynthesis.speak(speaker);
}
