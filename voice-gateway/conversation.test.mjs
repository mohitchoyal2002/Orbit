import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { handleConversation, isStopRequest, pcmFrames } from "./conversation.mjs";

test("preserves PCM across provider chunks and pads the last 20 ms frame", () => {
  const frames = [];
  const packetizer = pcmFrames(frame => frames.push(frame));
  const audio = Buffer.alloc(1701, 17);
  packetizer.write(audio.subarray(0, 319));
  packetizer.write(audio.subarray(319));
  packetizer.finish();
  assert.deepEqual(frames.map(frame => frame.length), [1600, 320]);
  assert.deepEqual(Buffer.concat(frames).subarray(0, 1701), audio);
});

test("recognizes common English, Hindi and Hinglish stop requests", () => {
  for (const line of ["Don’t call me again", "Please stop calling", "Call mat karo", "फोन मत कीजिए", "गलत नंबर"]) {
    assert.ok(isStopRequest(line), line);
  }
  assert.equal(isStopRequest("Please call after 3 p.m."), false);
});

test("streams caller audio, clears interrupted replies and drains final opt-outs", async () => {
  const events = [];
  const speechInput = [];
  const stt = new EventEmitter();
  stt.readyState = 1;
  stt.send = value => speechInput.push(JSON.parse(value));
  stt.close = () => stt.emit("close");
  stt.terminate = stt.close;
  const socket = {
    readyState: 1,
    send: value => events.push(JSON.parse(value)),
    close() { this.readyState = 3; },
  };
  const session = {
    variables: { preferred_language: "Hindi" }, greeting: "नमस्ते", transcript: [],
  };
  let ended = 0;
  const conversation = handleConversation(socket, "stream", session, {
    transcribe: () => stt,
    synthesize() {
      const stream = new EventEmitter();
      stream.cancel = () => {};
      stream.write = () => stream.emit("data", { audioContent: Buffer.alloc(320) });
      stream.end = () => stream.emit("end");
      return stream;
    },
    async *reply() { yield "ठीक है।"; },
  }, () => { ended++; });
  const event = (name, fields = {}) => stt.emit("message", JSON.stringify({ event: name, ...fields }));
  const media = Buffer.alloc(320).toString("base64");
  conversation.receive({ event: "media", stream_sid: "stream", media: { payload: media } });
  event("session.begin");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(speechInput[0], { event: "audio_input", audio: media });
  const greetingMark = events.find(item => item.event === "mark");
  conversation.receive(greetingMark);
  event("vad.speech_end");
  event("transcript.final", { text: "हाँ, बोलिए।" });
  await new Promise(resolve => setImmediate(resolve));
  event("vad.speech_start");
  assert.ok(events.some(item => item.event === "clear"));
  conversation.stop();
  assert.equal(ended, 0);
  event("transcript.final", { text: "कॉल मत करना" });
  event("session.end");
  assert.equal(ended, 1);
  assert.equal(session.optedOut, true);
  assert.deepEqual(session.transcript.map(turn => turn.role), ["agent", "user", "user"]);
});
