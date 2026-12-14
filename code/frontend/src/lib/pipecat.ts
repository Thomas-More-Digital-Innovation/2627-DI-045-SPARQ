import { PipecatClient } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport, WavMediaManager } from "@pipecat-ai/small-webrtc-transport";

// One client for the whole app; the voice session survives page navigation.
// WavMediaManager handles the microphone with browser APIs only. The default
// (DailyMediaManager) loads a script from Daily's CDN and needs eval: not allowed here.
// A chat needs no sound: then it leaves the microphone alone, so the browser doesn't ask for it.
class MediaManager extends WavMediaManager {
  textOnly = false;
  async initialize() {
    if (!this.textOnly) await super.initialize();
  }
  async connect() {
    if (!this.textOnly) await super.connect();
  }
  async disconnect() {
    if (!this.textOnly) await super.disconnect();
  }
}
const media = new MediaManager();

export const client = new PipecatClient({
  transport: new SmallWebRTCTransport({ mediaManager: media }),
  enableMic: true,
  enableCam: false,
});

/**
 * Same-origin: Vite (dev) and nginx (Docker) proxy /start and /sessions to the backend.
 * The session cookie is sent along; the backend adds the user (and their language)
 * from its database.
 */
export function connect(agentId: number | null, mode: "call" | "chat", goOn = false) {
  media.textOnly = mode === "chat";
  return client.startBotAndConnect({
    endpoint: "/start",
    // Only the choice of agent, and call or chat: the backend checks it and loads the agent itself.
    requestData: { transport: "webrtc", body: { agent_id: agentId, mode, continue: goOn } },
  });
}
