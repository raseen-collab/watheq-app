/** وثيق — تحويل الفويس العربي إلى نص (ElevenLabs Scribe) — ELEVENLABS_API_KEY في Vercel */
import { sttConfidence } from "./core";

export async function transcribe(buf: Buffer, mime: string): Promise<{ text: string; confidence: number } | null> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  try {
    const fd = new FormData();
    const ext = /mpeg|mp3/.test(mime) ? "mp3" : /mp4|m4a|aac/.test(mime) ? "m4a" : /wav/.test(mime) ? "wav" : "ogg";
    fd.append("file", new Blob([new Uint8Array(buf)], { type: mime.split(";")[0] || "audio/ogg" }), `voice.${ext}`);
    fd.append("model_id", process.env.SUPPORT_STT_MODEL || "scribe_v2");
    fd.append("language_code", "ara");
    fd.append("tag_audio_events", "false");
    const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: fd, cache: "no-store" });
    if (!res.ok) { console.error("stt", res.status, (await res.text()).slice(0, 200)); return null; }
    const j = await res.json();
    const text = String(j?.text || "").trim();
    return { text, confidence: sttConfidence(j?.words, j?.language_probability) };
  } catch (e) {
    console.error("stt", e);
    return null;
  }
}
