# Hybrid voice calling

OrbitFlow can route selected Hindi and English workspaces through Exotel AgentStream, Sarvam Saaras realtime transcription, Groq GPT-OSS 20B and Google Chirp 3 HD. The same OrbitFlow queue enforces consent, suppression, calling hours and limits. Calls use an approved Exotel caller ID, disable audio recording and store written results through the existing OrbitFlow callback.

## Run the gateway

Use Node.js 22.13+ and run these commands from the repository root.

```sh
npm ci --prefix voice-gateway
npm --prefix voice-gateway test
```

Use [the gateway environment example](../voice-gateway/env.example) for configuration. Exotel must enable India Connect Voice AI and AgentStream on the account. Enable Cloud Text-to-Speech and provide Google Application Default Credentials with synthesis access. Keep model credentials and the Exotel API token in the gateway environment. Start it with `npm --prefix voice-gateway start`.

Run one gateway instance behind a public HTTPS endpoint that supports WebSocket upgrades and five-minute connections. Set `VOICE_GATEWAY_PUBLIC_URL` to that endpoint and `VOICE_GATEWAY_ORBIT_URL` to the OrbitFlow callback origin. The Worker currently sends results to the existing production callback at `https://www.orbitflow.work`. Keep proxy access logs from storing query strings or callback paths containing credentials.

The gateway holds active sessions in memory. A restart can interrupt calls or result delivery. OrbitFlow marks overdue attempts for review and avoids redialing ambiguous dispatches. Check the Exotel call history before reconciling such an attempt.

## Enable a pilot workspace

Set these server-side values in the OrbitFlow site environment.

- `ORBIT_HYBRID_VOICE_CLIENTS` is a JSON array of client UUIDs.
- `ORBIT_HYBRID_VOICE_URL` is the gateway HTTPS origin.
- `ORBIT_HYBRID_VOICE_CALLER_ID` matches the gateway's `EXOTEL_CALLER_ID`.
- `ORBIT_HYBRID_VOICE_TOKEN` matches the gateway secret and has at least 32 characters.

Workspaces outside the array continue with their existing Sarvam Voice Agents configuration. For the selected workspace, open **Calling → Agent setup → Check voice connection**. This verifies gateway reachability and shared authentication. Live provider credentials, number routing and audio still need a consented test call. Calls support spoken opt-out in Hindi and English and pressing 9.

## Measure latency

The gateway logs `voice_reply_audio_sent` in milliseconds between Sarvam’s speech-end event and sending first reply audio to Exotel. Measure the caller-side pause separately with a consented test, since the gateway metric excludes silence detection and phone playback. Compare median and p95 across short Hindi, English and Hinglish turns. Test interruptions, wrong numbers, opt-outs, unanswered calls and result delivery before enabling live enquiries.

Protocol references include [Exotel AgentStream](https://developer.exotel.com/docs/agentstream/websocket-protocol), [Sarvam Realtime STT](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming), [Groq Chat](https://console.groq.com/docs/reasoning), and [Google streaming TTS](https://docs.cloud.google.com/text-to-speech/docs/create-audio-text-streaming).
