// A stand-in for Gemini Live, so the voice assistant can be tested in a real browser without a Google key.
//
// Real: the page, the microphone pipeline (Chrome's fake device), the MedPilot API, the database and the model service.
// Faked: the voice token (never leaves the page) and the Gemini Live WebSocket. The test plays the model: `say(tool, args)`
// sends the tool call a model would send and returns what the app answered, so the test can check that answer.

const SOCKET = /generativelanguage\.googleapis\.com/;
const FAKE_TOKEN = { token: "fake-token", model: "fake-live", config: {} };

async function installFakeGemini(page, { tokenStatus = 200, tokenBody = FAKE_TOKEN } = {}) {
  const frames = []; // everything the app sent to the "model", except microphone audio
  let socket = null;
  let nextId = 1;

  await page.route("**/api/voice/config", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ provider: "gemini" }) }));
  await page.route("**/api/voice/token", (route) =>
    route.fulfill({ status: tokenStatus, contentType: "application/json", body: JSON.stringify(tokenBody) }),
  );

  await page.routeWebSocket(SOCKET, (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      let message;
      try {
        message = JSON.parse(typeof raw === "string" ? raw : raw.toString());
      } catch {
        return;
      }
      if (message.realtimeInput?.audio) return;
      frames.push(message);
      if (message.setup) ws.send(JSON.stringify({ setupComplete: {} }));
    });
  });

  const responses = () => frames.filter((f) => f.toolResponse).flatMap((f) => f.toolResponse.functionResponses);
  const texts = () => frames.map((f) => f.realtimeInput?.text).filter(Boolean);

  return {
    frames,
    texts,
    responses,
    /** The model calls a tool. Resolves with the response the app sent back for that call. */
    async say(name, args = {}, timeout = 60_000) {
      const id = `call-${nextId++}`;
      const deadline = Date.now() + timeout;
      while (!socket && Date.now() < deadline) await page.waitForTimeout(50);
      if (!socket) throw new Error("The app never opened the (fake) Gemini connection");
      socket.send(JSON.stringify({ toolCall: { functionCalls: [{ id, name, args }] } }));
      while (Date.now() < deadline) {
        const answer = responses().find((r) => r.id === id);
        if (answer) return answer.response;
        await page.waitForTimeout(100);
      }
      throw new Error(`No tool response for ${name} within ${timeout} ms`);
    },
    /** Something the model "says", to check the caption. */
    speak(text) {
      socket?.send(JSON.stringify({ serverContent: { outputTranscription: { text } } }));
    },
  };
}

module.exports = { installFakeGemini };
