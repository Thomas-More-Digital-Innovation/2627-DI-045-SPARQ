import { PipecatClient } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport, WavMediaManager } from "@pipecat-ai/small-webrtc-transport";

// One client for the whole app; the voice session survives page navigation.
// WavMediaManager handles the microphone with browser APIs only. The default
// (DailyMediaManager) loads a script from Daily's CDN and needs eval: not allowed here.
export const client = new PipecatClient({
  transport: new SmallWebRTCTransport({ mediaManager: new WavMediaManager() }),
  enableMic: true,
  enableCam: false,
});

/**
 * Same-origin: Vite (dev) and nginx (Docker) proxy /start and /sessions to the backend.
 * The session cookie is sent along; the backend adds the user (and their language)
 * from its database.
 */
export function connect(agentId: number | null) {
  return client.startBotAndConnect({
    endpoint: "/start",
    // Only the choice of agent: the backend checks it and loads the agent itself.
    requestData: { transport: "webrtc", body: { agent_id: agentId } },
  });
}
