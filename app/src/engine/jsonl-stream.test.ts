import { Buffer } from "node:buffer";
import { afterEach, describe, expect, test, vi } from "vitest";
import { EngineBridgeError } from "./errors.ts";
import { createJsonLineDecoder, createRequestCorrelator, encodeJsonLine, type EngineStreamEvent } from "./jsonl-stream.ts";
import { ENGINE_PROTOCOL_VERSION, type EngineRequestBody, type EngineResponse } from "./protocol.ts";

const signBody: EngineRequestBody = {
  command: "sign",
  inputPath: "/docs/a.pdf",
  outputPath: "/docs/a (signed).pdf",
  level: "B-LT",
  intent: "approval",
  lockedFields: [],
  refuseIfRevocationUnreachable: true,
  credential: { kind: "self-signed", commonName: "Ada" },
};

const sentId = (line: string): string => (JSON.parse(line) as { requestId: string }).requestId;

describe("engine JSON-lines stream", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test("Rule: decoder handles partial byte/text chunks, CRLF, flush, and encode size limit", () => {
    const messages: EngineResponse[] = [];
    const errors: EngineBridgeError[] = [];
    const decoder = createJsonLineDecoder({ onMessage: (m) => messages.push(m), onProtocolError: (e) => errors.push(e) });

    const replyOne: EngineResponse = { protocolVersion: ENGINE_PROTOCOL_VERSION, requestId: "req-1", command: "health", ok: true, payload: { ready: true } };
    const replyTwo: EngineResponse = { protocolVersion: ENGINE_PROTOCOL_VERSION, requestId: "req-2", command: "sign", ok: false, errorCode: "WRONG_PIN" };

    for (const byte of Buffer.from(`${JSON.stringify(replyOne)}\r\n`, "utf8")) decoder.pushChunk(Uint8Array.of(byte));
    decoder.pushChunk(`\n\r\n${JSON.stringify(replyTwo)}\r\n${JSON.stringify(replyOne)}`);
    decoder.flush();

    expect(errors).toEqual([]);
    expect(messages).toEqual([replyOne, replyTwo, replyOne]);

    const encoded = encodeJsonLine({ protocolVersion: 1, requestId: "req-enc", command: "health" });
    expect(encoded.endsWith("\n")).toBe(true);
    expect(() => encodeJsonLine({ protocolVersion: 1, requestId: "req-big", command: "verify", inputPath: "/a.pdf", verificationTime: "now", trustedFingerprints: ["A".repeat(16 * 1024 * 1024)] })).toThrow(EngineBridgeError);
  });

  test("Rule: reply must match both request id and command so a health reply cannot complete a sign request", async () => {
    const sent: string[] = [];
    const events: EngineStreamEvent[] = [];
    const correlator = createRequestCorrelator({ writeLine: (line) => sent.push(line), onEvent: (e) => events.push(e) });

    const signPromise = correlator.send(signBody);
    const id = sentId(sent[0]!);
    correlator.receiveResponse({ protocolVersion: 1, requestId: id, command: "health", ok: true, payload: { ready: true } });

    await expect(signPromise).rejects.toMatchObject({ name: "EngineBridgeError", code: "PROTOCOL_ERROR", requestId: id });
    expect(events).toEqual([{ event: "engine.command_mismatch", requestIdLength: id.length }]);
  });

  test("Rule: session ids never repeat after timeout and late answers are dropped with a logged named event", async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const sent: string[] = [];
    const correlator = createRequestCorrelator({ writeLine: (line) => sent.push(line), timeoutMilliseconds: 500 });

    const first = correlator.send({ command: "health" });
    const firstId = sentId(sent[0]!);
    const firstCheck = expect(first).rejects.toMatchObject({ code: "ENGINE_TIMEOUT", requestId: firstId });
    await vi.advanceTimersByTimeAsync(500);
    await firstCheck;

    const second = correlator.send({ command: "health" });
    const secondId = sentId(sent[1]!);
    expect(secondId).not.toBe(firstId);

    // Late reply for the timed-out request must be logged with event name and length only, never raw engine text.
    correlator.receiveResponse({ protocolVersion: 1, requestId: firstId, command: "health", ok: true, payload: { stale: true } });
    expect(warnSpy).toHaveBeenCalledWith("engine.late_response", { requestIdLength: firstId.length });

    const freshReply: EngineResponse = { protocolVersion: 1, requestId: secondId, command: "health", ok: true, payload: { ready: true } };
    correlator.receiveResponse(freshReply);
    expect(await second).toEqual(freshReply);
  });

  test("Rule: timeout keeps the stream-generated id even if the caller mutates its request object", async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const correlator = createRequestCorrelator({ writeLine: (line) => sent.push(line), timeoutMilliseconds: 500 });

    const callerRequest = { protocolVersion: 1 as const, requestId: "caller-1", command: "health" as const };
    const first = correlator.send(callerRequest);
    const firstId = sentId(sent[0]!);
    expect(firstId).not.toBe("caller-1");

    await vi.advanceTimersByTimeAsync(200);
    const second = correlator.send({ command: "list-tokens" });
    const secondId = sentId(sent[1]!);
    // Caller mutates its request object to point at the second request's id; timeout must still target firstId.
    callerRequest.requestId = secondId;

    const timeoutCheck = expect(first).rejects.toMatchObject({ code: "ENGINE_TIMEOUT", requestId: firstId });
    await vi.advanceTimersByTimeAsync(300);
    await timeoutCheck;

    const secondReply: EngineResponse = { protocolVersion: 1, requestId: secondId, command: "list-tokens", ok: true, payload: { tokens: [] } };
    correlator.receiveResponse(secondReply);
    expect(await second).toEqual(secondReply);
  });

  test("Rule: oversized bytes are dropped as they arrive and fail their pending request at once", async () => {
    const sent: string[] = [];
    const events: EngineStreamEvent[] = [];
    const correlator = createRequestCorrelator({ writeLine: (line) => sent.push(line), maxLineBytes: 120, onEvent: (e) => events.push(e) });

    const signPromise = correlator.send(signBody);
    const healthPromise = correlator.send({ command: "health" });
    const id1 = sentId(sent[0]!);
    const id2 = sentId(sent[1]!);

    // Push an oversized chunk WITHOUT a trailing newline: id1 must fail immediately without holding the whole chunk.
    const oversizedPrefix = Buffer.from(`{"protocolVersion":1,"requestId":"${id1}","command":"sign","ok":true,"payload":{"blob":"${"x".repeat(500)}`, "utf8");
    correlator.pushChunk(oversizedPrefix);
    await expect(signPromise).rejects.toMatchObject({ code: "PROTOCOL_ERROR", requestId: id1 });

    // Rest of oversized line is discarded until newline; unrelated request id2 still completes cleanly.
    const healthReply: EngineResponse = { protocolVersion: 1, requestId: id2, command: "health", ok: true, payload: { ready: true } };
    correlator.pushChunk(Buffer.from(`${"y".repeat(200)}\n${JSON.stringify(healthReply)}\n`, "utf8"));
    expect(await healthPromise).toEqual(healthReply);

    // An oversized line with no requestId in its prefix also fails the active request at once.
    const thirdPromise = correlator.send({ command: "health" });
    correlator.pushChunk(Buffer.from(`{"payload":"${"z".repeat(200)}`, "utf8"));
    await expect(thirdPromise).rejects.toMatchObject({ code: "PROTOCOL_ERROR", requestId: sentId(sent[2]!) });
    expect(events.some((event) => event.event === "engine.protocol_error")).toBe(true);
  });

  test("Rule: out-of-order replies resolve matching callers and engine crash fails all pending requests", async () => {
    const sent: string[] = [];
    const correlator = createRequestCorrelator({ writeLine: (line) => sent.push(line) });

    const p1 = correlator.send({ command: "health" });
    const p2 = correlator.send({ command: "list-tokens" });
    const [id1, id2] = [sentId(sent[0]!), sentId(sent[1]!)];

    const r2: EngineResponse = { protocolVersion: 1, requestId: id2, command: "list-tokens", ok: true, payload: { tokens: ["PIV"] } };
    const r1: EngineResponse = { protocolVersion: 1, requestId: id1, command: "health", ok: true, payload: { ready: true } };
    correlator.receiveResponse(r2);
    correlator.receiveResponse(r1);
    expect(await p2).toEqual(r2);
    expect(await p1).toEqual(r1);

    const a = correlator.send({ command: "health" });
    const b = correlator.send({ command: "list-tokens" });
    const checkA = expect(a).rejects.toMatchObject({ code: "ENGINE_CRASHED", requestId: sentId(sent[2]!) });
    const checkB = expect(b).rejects.toMatchObject({ code: "ENGINE_CRASHED", requestId: sentId(sent[3]!) });
    correlator.failAll();
    await checkA;
    await checkB;
  });

  test("Rule: invalid late reply is dropped with a named event and leaves other pending requests alive", async () => {
    const sent: string[] = [];
    const events: EngineStreamEvent[] = [];
    const correlator = createRequestCorrelator({ writeLine: (line) => sent.push(line), onEvent: (e) => events.push(e) });

    const signPromise = correlator.send(signBody);
    const id1 = sentId(sent[0]!);

    correlator.pushChunk('{"protocolVersion":1,"requestId":"req-0","command":"sign","ok":false,"errorCode":"UNKNOWN_CODE"}\n');
    expect(events).toEqual([{ event: "engine.invalid_late_response", requestIdLength: "req-0".length }]);

    const legitimateReply: EngineResponse = { protocolVersion: 1, requestId: id1, command: "sign", ok: true, payload: { signed: true } };
    correlator.pushChunk(`${JSON.stringify(legitimateReply)}\n`);
    expect(await signPromise).toEqual(legitimateReply);
  });

  test("Rule: reused input buffer cannot mutate a buffered partial reply into another pending request", async () => {
    const sent: string[] = [];
    const correlator = createRequestCorrelator({ writeLine: (line) => sent.push(line) });

    const first = correlator.send({ command: "health" });
    const second = correlator.send({ command: "health" });
    const [id1, id2] = [sentId(sent[0]!), sentId(sent[1]!)];

    const sharedBuffer = Buffer.from(`{"protocolVersion":1,"requestId":"${id1}","command":"health",`, "utf8");
    correlator.pushChunk(sharedBuffer);
    // Overwrite the caller's buffer in place with the second request's id before the line finishes.
    sharedBuffer.write(`{"protocolVersion":1,"requestId":"${id2}","command":"health",`, 0, "utf8");
    correlator.pushChunk(Buffer.from('"ok":true,"payload":{"from":"first"}}\n', "utf8"));

    const secondReply: EngineResponse = { protocolVersion: 1, requestId: id2, command: "health", ok: true, payload: { from: "second" } };
    correlator.pushChunk(Buffer.from(`${JSON.stringify(secondReply)}\n`, "utf8"));

    expect(await first).toEqual({ protocolVersion: 1, requestId: id1, command: "health", ok: true, payload: { from: "first" } });
    expect(await second).toEqual(secondReply);
  });

  test("Rule: diagnostic logs never include engine text or request ids, only the event name and length", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const correlator = createRequestCorrelator({ writeLine: () => {} });

    const secretLateId = "PIN_849201_secret";
    const secretInvalidId = "PASS_CorrectHorse";
    correlator.receiveResponse({ protocolVersion: 1, requestId: secretLateId, command: "health", ok: true, payload: {} });
    correlator.pushChunk(`{"protocolVersion":1,"requestId":"${secretInvalidId}","command":"sign","ok":false,"errorCode":"UNKNOWN"}\n`);

    expect(warnSpy).toHaveBeenNthCalledWith(1, "engine.late_response", { requestIdLength: secretLateId.length });
    expect(warnSpy).toHaveBeenNthCalledWith(2, "engine.invalid_late_response", { requestIdLength: secretInvalidId.length });
    const logged = JSON.stringify(warnSpy.mock.calls);
    expect(logged).not.toContain(secretLateId);
    expect(logged).not.toContain(secretInvalidId);
    expect(logged).not.toContain("health");
    expect(logged).not.toContain("UNKNOWN");
  });

  test("Rule: characters split across byte or string chunks stay whole at the exact byte limit", () => {
    const reply: EngineResponse = { protocolVersion: 1, requestId: "req-1", command: "health", ok: true, payload: { label: "A😃B" } };
    const line = JSON.stringify(reply);
    const exactBytes = Buffer.byteLength(line, "utf8");

    const stringMessages: EngineResponse[] = [];
    const stringErrors: EngineBridgeError[] = [];
    const stringDecoder = createJsonLineDecoder({
      maxLineBytes: exactBytes,
      onMessage: (m) => stringMessages.push(m),
      onProtocolError: (e) => stringErrors.push(e),
    });
    const splitAt = line.indexOf("\uD83D") + 1;
    stringDecoder.pushChunk(line.slice(0, splitAt));
    stringDecoder.pushChunk(`${line.slice(splitAt)}\n`);
    expect(stringErrors).toEqual([]);
    expect(stringMessages).toEqual([reply]);

    const byteMessages: EngineResponse[] = [];
    const byteErrors: EngineBridgeError[] = [];
    const byteDecoder = createJsonLineDecoder({
      maxLineBytes: exactBytes,
      onMessage: (m) => byteMessages.push(m),
      onProtocolError: (e) => byteErrors.push(e),
    });
    const raw = Buffer.from(`${line}\n`, "utf8");
    const emojiOffset = raw.indexOf(0xf0);
    const reusable = Buffer.alloc(emojiOffset + 2);
    raw.copy(reusable, 0, 0, emojiOffset + 2);
    byteDecoder.pushChunk(reusable);
    reusable.fill(0x58);
    byteDecoder.pushChunk(raw.subarray(emojiOffset + 2));
    expect(byteErrors).toEqual([]);
    expect(byteMessages).toEqual([reply]);
  });
});
