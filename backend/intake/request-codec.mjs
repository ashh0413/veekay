// Server-side boundary for offline synthetic fixtures. This module exposes no HTTP route.
import { createCipheriv, createDecipheriv, createHmac, createSecretKey, randomBytes, timingSafeEqual } from "node:crypto";

export const SYNTHETIC_BODY_LIMIT = 8192;
const CONTEXT_LIMIT = 16384;
const VERSION = 1;
const NONCE_SIZE = 12;
const TAG_SIZE = 16;
const HEADER_SIZE = 1 + NONCE_SIZE + TAG_SIZE;
const MODEL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JSON_CONTENT = /^application\/json(?:[ \t]*;[ \t]*charset[ \t]*=[ \t]*(?:utf-8|"utf-8"))?$/i;
const INTENTS = new Set(["quote", "technical", "sample", "showroom", "service", "compatibility"]);
const ROLES = new Set(["required", "alternative"]);
const FIXTURES = new Set(["sheet-signage", "roll-graphics", "textile", "equipment", "showroom", "service"]);
const NOTES = new Set(["synthetic-fit-check", "synthetic-configuration", "synthetic-compatibility"]);

export class SyntheticIntakeError extends Error {
  constructor(status, code) {
    super(code);
    this.name = "SyntheticIntakeError";
    this.status = status;
    this.code = code;
  }
}

function invalid() {
  return new SyntheticIntakeError(400, "invalid_synthetic_enquiry");
}

function requestIdentity(key, intent) {
  if (typeof key !== "string" || key.length !== 36 || !UUID_V4.test(key) || !INTENTS.has(intent)) throw invalid();
  return [key.toLowerCase(), intent];
}

function isModelId(value) {
  return typeof value === "string" && value.length <= 96 && value === value.trim() && MODEL_ID.test(value);
}

function hasFields(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function checkedContext(value) {
  if (!hasFields(value, ["fixture", "noteCode"]) || !FIXTURES.has(value.fixture) || !NOTES.has(value.noteCode)) throw invalid();
  return { fixture: value.fixture, noteCode: value.noteCode };
}

function normalizedRequest(value, allowedIds) {
  if (!hasFields(value, ["requestKey", "intent", "lines", "context"])) throw invalid();
  const [requestKey, intent] = requestIdentity(value.requestKey, value.intent);
  if (!Array.isArray(value.lines) || value.lines.length > 8 || (intent === "quote" && value.lines.length === 0)) throw invalid();
  const chosen = new Set();
  const lines = value.lines.map(line => {
    if (!hasFields(line, ["model_id", "quantity", "role"]) || !isModelId(line.model_id) || !allowedIds.has(line.model_id)
      || chosen.has(line.model_id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99 || !ROLES.has(line.role)) {
      throw invalid();
    }
    chosen.add(line.model_id);
    return { model_id: line.model_id, quantity: line.quantity, role: line.role };
  });
  return { requestKey, intent, lines, context: checkedContext(value.context) };
}

function parseStrictJson(text) {
  const parsed = JSON.parse(text);
  const containers = [];
  let keyToken;
  // Native parsing validates the grammar. Only inspect decoded object member names for repeats.
  for (const [token] of text.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:]/g)) {
    if (token === "{") containers.push(new Set());
    else if (token === "[") containers.push(null);
    else if (token === "}" || token === "]") containers.pop();
    else if (token === ":") {
      const fields = containers.at(-1);
      const key = JSON.parse(keyToken);
      if (fields.has(key)) throw invalid();
      fields.add(key);
    } else {
      keyToken = token;
    }
  }
  return parsed;
}

async function readJson(body, contentType) {
  if (typeof contentType !== "string" || contentType !== contentType.trim() || !JSON_CONTENT.test(contentType)) {
    throw new SyntheticIntakeError(415, "synthetic_json_required");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const chunks = body instanceof Uint8Array ? [body] : body;
  let received = 0;
  let text = "";
  try {
    for await (const chunk of chunks) {
      if (!(chunk instanceof Uint8Array)) throw invalid();
      received += chunk.byteLength;
      if (received > SYNTHETIC_BODY_LIMIT) throw new SyntheticIntakeError(413, "synthetic_request_too_large");
      text += decoder.decode(chunk, { stream: true });
    }
    return parseStrictJson(text + decoder.decode());
  } catch (error) {
    if (error instanceof SyntheticIntakeError) throw error;
    throw invalid();
  }
}

function associatedData(requestKey, intent) {
  return Buffer.from(JSON.stringify(["veekay-intake-context", VERSION, requestKey, intent]));
}

export function createSyntheticIntakeCodec({ allowedModelIds, fingerprintKey, encryptionKey, retentionDays }) {
  if (!(fingerprintKey instanceof Uint8Array) || fingerprintKey.byteLength !== 32
    || !(encryptionKey instanceof Uint8Array) || encryptionKey.byteLength !== 32
    || timingSafeEqual(fingerprintKey, encryptionKey)) {
    throw new TypeError("Inject two distinct 32-byte intake keys");
  }
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 365) {
    throw new TypeError("Synthetic retention must be between 1 and 365 days");
  }
  if (!Array.isArray(allowedModelIds) && !(allowedModelIds instanceof Set)) throw new TypeError("Supply a collection of permitted model IDs");
  const allowedIds = new Set(allowedModelIds);
  if (!allowedIds.size || [...allowedIds].some(id => !isModelId(id))) throw new TypeError("Supply the permitted model IDs");
  const hmacKey = createSecretKey(fingerprintKey);
  const sealKey = createSecretKey(encryptionKey);

  return {
    async prepare(body, contentType) {
      const request = normalizedRequest(await readJson(body, contentType), allowedIds);
      const { requestKey, intent, lines, context } = request;
      const fingerprint = createHmac("sha256", hmacKey)
        .update("veekay-intake-idempotency-v1\0")
        .update(JSON.stringify(request)).digest();
      const nonce = randomBytes(NONCE_SIZE);
      const cipher = createCipheriv("aes-256-gcm", sealKey, nonce, { authTagLength: TAG_SIZE });
      cipher.setAAD(associatedData(requestKey, intent));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(context), "utf8"), cipher.final()]);
      const sealedContext = Buffer.concat([Buffer.of(VERSION), nonce, cipher.getAuthTag(), ciphertext]);
      return { requestKey, fingerprint, intent, lines, sealedContext, retentionDays };
    },

    openContext(packet) {
      try {
        const { requestKey, intent, sealedContext } = packet;
        const [key, selectedIntent] = requestIdentity(requestKey, intent);
        if (!(sealedContext instanceof Uint8Array) || sealedContext.byteLength <= HEADER_SIZE
          || sealedContext.byteLength > CONTEXT_LIMIT || sealedContext[0] !== VERSION) throw invalid();
        const decipher = createDecipheriv("aes-256-gcm", sealKey, sealedContext.subarray(1, 1 + NONCE_SIZE), { authTagLength: TAG_SIZE });
        decipher.setAAD(associatedData(key, selectedIntent));
        decipher.setAuthTag(sealedContext.subarray(1 + NONCE_SIZE, HEADER_SIZE));
        const plaintext = Buffer.concat([decipher.update(sealedContext.subarray(HEADER_SIZE)), decipher.final()]);
        return checkedContext(JSON.parse(plaintext.toString("utf8")));
      } catch {
        throw new SyntheticIntakeError(400, "invalid_sealed_synthetic_context");
      }
    }
  };
}
