// Bounded JSON-lines framing and session-scoped request/response correlation for the signing engine.
import { EngineBridgeError, toPlainEngineError } from "./errors.ts";
import {
  ENGINE_PROTOCOL_VERSION, MAX_JSONL_LINE_BYTES, validateEngineRequest, validateEngineResponse,
  type EngineCommand, type EngineRequest, type EngineRequestBody, type EngineResponse,
} from "./protocol.ts";

const DEFAULT_TIMEOUT_MILLISECONDS = 30_000;
const NEWLINE_BYTE = 0x0a;
const REQUEST_ID_PREFIX = /"requestId"\s*:\s*"([^"\\\s]{1,64})"/;
const textEncoder = new TextEncoder();
const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

export type EngineStreamEvent = {
  event: "engine.late_response" | "engine.invalid_late_response" | "engine.command_mismatch" | "engine.protocol_error";
  requestIdLength: number;
};

export function encodeJsonLine(request: EngineRequest): string {
  const validated = validateEngineRequest(request);
  const line = `${JSON.stringify(validated)}\n`;
  if (line.length > MAX_JSONL_LINE_BYTES || textEncoder.encode(line).byteLength > MAX_JSONL_LINE_BYTES) {
    throw toPlainEngineError({ code: "INVALID_REQUEST", requestId: validated.requestId });
  }
  return line;
}

export function createJsonLineDecoder(options: {
  onMessage: (response: EngineResponse) => void;
  onProtocolError: (error: EngineBridgeError) => void;
  maxLineBytes?: number;
}) {
  const maxLineBytes = options.maxLineBytes ?? MAX_JSONL_LINE_BYTES;
  if (!Number.isInteger(maxLineBytes) || maxLineBytes <= 0) throw toPlainEngineError({ code: "INVALID_REQUEST" });

  // One streaming TextDecoder keeps split UTF-8 sequences whole and never retains caller buffers.
  const textDecoder = new TextDecoder("utf-8");
  let lineBuffer = "";
  let bufferedBytes = 0;
  let pendingHighSurrogate = "";
  let discarding = false;
  const reset = () => { lineBuffer = ""; bufferedBytes = 0; pendingHighSurrogate = ""; textDecoder.decode(); };

  function emitLine(raw: string): void {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!line.trim()) return;
    try {
      options.onMessage(validateEngineResponse(JSON.parse(line)));
    } catch (error) {
      const requestId = error instanceof EngineBridgeError ? error.requestId : (REQUEST_ID_PREFIX.exec(line)?.[1] ?? null);
      options.onProtocolError(error instanceof EngineBridgeError ? error : toPlainEngineError({ code: "PROTOCOL_ERROR", requestId }));
    }
  }

  function dropOversized(oversized: { tailText: string; hasNewline: boolean }): void {
    const prefix = (lineBuffer.length >= 512 ? lineBuffer : `${lineBuffer}${textDecoder.decode()}${oversized.tailText}`).slice(0, 512);
    const requestId = REQUEST_ID_PREFIX.exec(prefix)?.[1] ?? null;
    reset();
    discarding = !oversized.hasNewline;
    options.onProtocolError(toPlainEngineError({ code: "PROTOCOL_ERROR", requestId }));
  }

  function pushBytes(chunk: Uint8Array): void {
    for (let start = 0; start < chunk.byteLength; ) {
      const newlineIndex = chunk.indexOf(NEWLINE_BYTE, start);
      const hasNewline = newlineIndex !== -1;
      const end = hasNewline ? newlineIndex : chunk.byteLength;
      const segmentBytes = end - start;
      if (discarding) {
        if (hasNewline) discarding = false;
      } else if (bufferedBytes + segmentBytes > maxLineBytes) {
        // Check size before buffering; inspect only a bounded prefix to fail its request at once.
        const take = Math.max(0, Math.min(maxLineBytes, 512) - bufferedBytes);
        const tailText = take > 0 ? textDecoder.decode(chunk.subarray(start, Math.min(end, start + take))) : "";
        dropOversized({ tailText, hasNewline });
      } else if (hasNewline) {
        const line = lineBuffer + textDecoder.decode(chunk.subarray(start, end));
        reset();
        emitLine(line);
      } else if (segmentBytes > 0) {
        lineBuffer += textDecoder.decode(chunk.subarray(start, end), { stream: true });
        bufferedBytes += segmentBytes;
      }
      if (!hasNewline) break;
      start = newlineIndex + 1;
    }
  }

  function flushPendingSurrogate(): void {
    if (!pendingHighSurrogate) return;
    const lone = pendingHighSurrogate;
    pendingHighSurrogate = "";
    pushBytes(textEncoder.encode(lone));
  }

  function pushChunk(chunk: Uint8Array | string): void {
    if (typeof chunk !== "string") { flushPendingSurrogate(); pushBytes(chunk); return; }
    if (chunk.length === 0) return;
    const text = pendingHighSurrogate ? `${pendingHighSurrogate}${chunk}` : chunk;
    pendingHighSurrogate = "";
    for (let offset = 0; offset < text.length; ) {
      const newlineIndex = text.indexOf("\n", offset);
      const end = newlineIndex === -1 ? text.length : newlineIndex + 1;
      if (discarding) { discarding = newlineIndex === -1; offset = end; continue; }
      const segmentEnd = newlineIndex === -1 ? end : newlineIndex;
      const segmentLength = segmentEnd - offset;
      // UTF-8 is >= 1 byte per UTF-16 code unit; drop oversized string segments without encoding them whole.
      if (bufferedBytes + segmentLength > maxLineBytes) {
        const take = Math.max(0, Math.min(maxLineBytes, 512) - bufferedBytes);
        dropOversized({ tailText: text.slice(offset, offset + Math.min(segmentLength, take)), hasNewline: newlineIndex !== -1 });
      } else if (newlineIndex === -1 && segmentLength > 0 && isHighSurrogate(text.charCodeAt(segmentEnd - 1))) {
        pendingHighSurrogate = text[segmentEnd - 1]!;
        if (segmentEnd - 1 > offset) pushBytes(textEncoder.encode(text.slice(offset, segmentEnd - 1)));
      } else {
        pushBytes(textEncoder.encode(text.slice(offset, end)));
      }
      offset = end;
    }
  }

  function flush(): void {
    if (!discarding) flushPendingSurrogate();
    if (discarding) { discarding = false; reset(); return; }
    if (bufferedBytes > 0) { const line = lineBuffer + textDecoder.decode(); reset(); emitLine(line); }
  }

  return { pushChunk, flush };
}

export function createRequestCorrelator(options: {
  writeLine: (line: string) => void;
  timeoutMilliseconds?: number;
  maxLineBytes?: number;
  onEvent?: (event: EngineStreamEvent) => void;
}) {
  const timeoutMilliseconds = options.timeoutMilliseconds ?? DEFAULT_TIMEOUT_MILLISECONDS;
  if (!Number.isFinite(timeoutMilliseconds) || timeoutMilliseconds <= 0) throw toPlainEngineError({ code: "INVALID_REQUEST" });

  // Never log engine-supplied text (including request ids); only the event name and a length.
  const emitEvent = options.onEvent ?? ((event: EngineStreamEvent) => console.warn(event.event, { requestIdLength: event.requestIdLength }));
  let nextRequestNumber = 0;
  const pending = new Map<string, { command: EngineCommand; resolve: (response: EngineResponse) => void; reject: (error: EngineBridgeError) => void; timer: ReturnType<typeof setTimeout> }>();

  const takePending = (requestId: string) => {
    const entry = pending.get(requestId);
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    pending.delete(requestId);
    return entry;
  };

  const failPending = (code: "ENGINE_CRASHED" | "PROTOCOL_ERROR") => {
    for (const [requestId, entry] of [...pending]) { clearTimeout(entry.timer); pending.delete(requestId); entry.reject(toPlainEngineError({ code, requestId })); }
  };

  function send(request: EngineRequestBody): Promise<EngineResponse> {
    // Monotonic ids never repeat in a session, and closures keep our id so caller mutation cannot alter timeouts.
    const requestId = `req-${++nextRequestNumber}`;
    const envelope = { ...request, protocolVersion: ENGINE_PROTOCOL_VERSION, requestId };
    let line: string;
    try { line = encodeJsonLine(envelope); } catch (error) {
      return Promise.reject(error instanceof EngineBridgeError ? error : toPlainEngineError({ code: "INVALID_REQUEST", requestId }));
    }
    const command = envelope.command;
    return new Promise<EngineResponse>((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(requestId); reject(toPlainEngineError({ code: "ENGINE_TIMEOUT", requestId })); }, timeoutMilliseconds);
      pending.set(requestId, { command, resolve, reject, timer });
      try { options.writeLine(line); } catch (error) {
        takePending(requestId);
        reject(error instanceof EngineBridgeError ? error : toPlainEngineError({ code: "ENGINE_CRASHED", requestId }));
      }
    });
  }

  function receiveResponse(response: EngineResponse): void {
    const validated = validateEngineResponse(response);
    const entry = takePending(validated.requestId);
    if (!entry) { emitEvent({ event: "engine.late_response", requestIdLength: validated.requestId.length }); return; }
    if (entry.command !== validated.command) {
      emitEvent({ event: "engine.command_mismatch", requestIdLength: validated.requestId.length });
      entry.reject(toPlainEngineError({ code: "PROTOCOL_ERROR", requestId: validated.requestId }));
      return;
    }
    entry.resolve(validated);
  }

  const decoder = createJsonLineDecoder({
    ...(options.maxLineBytes !== undefined ? { maxLineBytes: options.maxLineBytes } : {}),
    onMessage: receiveResponse,
    onProtocolError: (error) => {
      if (error.requestId === null) {
        emitEvent({ event: "engine.protocol_error", requestIdLength: 0 });
        failPending("PROTOCOL_ERROR");
        return;
      }
      const entry = takePending(error.requestId);
      if (!entry) { emitEvent({ event: "engine.invalid_late_response", requestIdLength: error.requestId.length }); return; }
      emitEvent({ event: "engine.protocol_error", requestIdLength: error.requestId.length });
      entry.reject(error);
    },
  });

  return { send, receiveResponse, pushChunk: decoder.pushChunk, flush: decoder.flush, failAll: () => failPending("ENGINE_CRASHED") };
}
