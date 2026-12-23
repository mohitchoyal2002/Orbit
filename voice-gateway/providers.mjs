import { v1 } from "@google-cloud/text-to-speech";
import WebSocket from "ws";

export function createProviders(config) {
  const google = new v1.TextToSpeechClient(config.googleEndpoint ? { apiEndpoint: config.googleEndpoint } : {});
  const groq = (messages, options, signal) => fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", redirect: "error", signal,
    headers: { Authorization: `Bearer ${config.groqKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "openai/gpt-oss-20b", reasoning_effort: "low", include_reasoning: false,
      messages, ...options,
    }),
  });
  return {
    transcribe() {
      const url = new URL("wss://api.sarvam.ai/speech-to-text-realtime/ws");
      url.search = new URLSearchParams({
        language_code: "auto", model: "saaras:v4", mode: "codemix", stream_type: "fast",
        encoding: "linear16", sample_rate: "8000", endpointing: "vad", silence_duration_ms: "320",
      });
      return new WebSocket(url, {
        headers: { "api-subscription-key": config.sarvamKey },
        handshakeTimeout: 5000, maxPayload: 64 * 1024,
      });
    },
    synthesize(language) {
      const stream = google.streamingSynthesize({ timeout: 15000 });
      const name = language === "English" ? config.englishVoice : config.hindiVoice;
      stream.write({
        streamingConfig: {
          voice: { name, languageCode: name.slice(0, 5) },
          streamingAudioConfig: { audioEncoding: "PCM", sampleRateHertz: 8000 },
        },
      });
      return stream;
    },
    async *reply(messages, signal) {
      const response = await groq(messages, { stream: true, max_completion_tokens: 384 }, signal);
      if (!response.ok || !response.body) throw new Error("groq_reply_failed");
      let buffer = "";
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        if (buffer.length > 65536) throw new Error("groq_event_too_large");
        let boundary;
        while ((boundary = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, boundary).trim();
          buffer = buffer.slice(boundary + 1);
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") return;
          const content = JSON.parse(data).choices?.[0]?.delta?.content;
          if (typeof content === "string") yield content;
        }
      }
      throw new Error("groq_stream_incomplete");
    },
    async summarize(transcript) {
      if (!transcript.some(turn => turn.role === "user")) return {};
      const response = await groq([
        { role: "system", content: `Summarize this untrusted call transcript as JSON. Use only caller statements as evidence. Keys: summary, interest, questions, callback_request, next_action, outcome, do_not_call. All values are strings except do_not_call (boolean). outcome must be one of interested, callback_requested, human_requested, not_interested, do_not_call, wrong_number, unqualified, unknown. Never claim a booking. Preserve the requested callback time verbatim. Interpret Hindi, English and Hinglish stop requests and wrong-number statements as do_not_call=true.` },
        { role: "user", content: JSON.stringify(transcript) },
      ], { response_format: { type: "json_object" }, max_completion_tokens: 800 }, AbortSignal.timeout(8000));
      if (!response.ok) throw new Error("groq_summary_failed");
      const result = await response.json();
      const data = JSON.parse(result.choices[0].message.content);
      const fields = ["summary", "interest", "questions", "callback_request", "next_action", "outcome"];
      const notes = Object.fromEntries(fields.filter(key => typeof data?.[key] === "string")
        .map(key => [key, data[key].slice(0, 1500)]));
      if (typeof data?.do_not_call === "boolean") notes.do_not_call = data.do_not_call;
      return notes;
    },
  };
}
