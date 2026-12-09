// a stand-in for the Grok or Claude side of the voice assistant, so it can be tested in a real browser without a model key.
//
// Real: the page, the tool code in the browser, the MedPilot API, the database and the model service.
// Faked: GET /api/voice/config and POST /api/voice/chat (which would call Grok or Claude). The test plays the model:
// `say(tool, args)` types a request in the widget and answers it with that tool call, then returns what the app sent back.

async function installFakeClaude(page, { provider = "grok", claudeStatus = 200, claudeBody = null, speech = false } = {}) {
  const requests = []; // each body the app sent to the "model"
  const queue = []; // tool calls waiting to be returned for the next typed request
  let nextId = 1;

  // Headless Chromium cannot reach Google's speech service, so the real recogniser fails: take it away and use typed requests.
  if (!speech) await page.addInitScript(() => {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  });

  await page.route("**/api/voice/config", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ provider }) }));
  await page.route("**/api/voice/chat", (route) => {
    if (claudeStatus !== 200) return route.fulfill({ status: claudeStatus, contentType: "application/json", body: JSON.stringify(claudeBody || { message: "failed" }) });
    const { messages } = route.request().postDataJSON();
    requests.push(messages);
    const last = messages[messages.length - 1];
    let content = [{ type: "text", text: "OK." }];
    if (Array.isArray(last.content)) content = [{ type: "text", text: "Done." }]; // the tool results came back
    else if (queue.length) {
      const call = queue.shift();
      content = [{ type: "tool_use", id: call.id, name: call.name, input: call.input }];
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stopReason: content[0].type === "tool_use" ? "tool_use" : "end_turn", content }) });
  });

  const results = () =>
    requests.flatMap((messages) => {
      const last = messages[messages.length - 1];
      return Array.isArray(last.content) ? last.content.filter((b) => b.type === "tool_result").map((b) => ({ id: b.tool_use_id, response: JSON.parse(b.content) })) : [];
    });
  const texts = () => requests.map((m) => m[m.length - 1]).filter((m) => typeof m.content === "string").map((m) => m.content);

  return {
    requests,
    texts,
    results,
    /** The model calls a tool. Resolves with the response the app sent back for that call. */
    async say(name, args = {}, timeout = 60_000) {
      const id = `call-${nextId++}`;
      queue.push({ id, name, input: args });
      await page.getByLabel("Type a request").fill(`go ${id}`);
      await page.getByRole("button", { name: "Send" }).click();
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const answer = results().find((r) => r.id === id);
        if (answer) return answer.response;
        await page.waitForTimeout(100);
      }
      throw new Error(`No tool response for ${name} within ${timeout} ms`);
    },
  };
}

module.exports = { installFakeClaude };
