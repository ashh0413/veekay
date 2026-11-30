import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createSyntheticIntakeCodec, SYNTHETIC_BODY_LIMIT } from "../backend/intake/request-codec.mjs";

const requestKey = randomUUID();
const modelIds = Array.from({ length: 9 }, (_, index) => "sample-model-" + (index + 1));
const options = {
  allowedModelIds: modelIds,
  fingerprintKey: Buffer.alloc(32, 11),
  encryptionKey: Buffer.alloc(32, 29),
  retentionDays: 14
};
const codec = createSyntheticIntakeCodec(options);
const contentType = "application/json";
const fixture = {
  requestKey,
  intent: "sample",
  lines: [
    { model_id: modelIds[0], quantity: 1, role: "required" },
    { model_id: modelIds[1], quantity: 2, role: "alternative" }
  ],
  context: { fixture: "sheet-signage", noteCode: "synthetic-fit-check" }
};
const json = value => Buffer.from(JSON.stringify(value));
const prepare = value => codec.prepare(json(value), contentType);
const invalid = { status: 400, code: "invalid_synthetic_enquiry" };
const invalidSeal = { status: 400, code: "invalid_sealed_synthetic_context" };

test("normalizes UUIDs and field order while keeping meaningful RFQ line order", async () => {
  const first = await prepare(fixture);
  const reordered = await prepare({
    context: { noteCode: fixture.context.noteCode, fixture: fixture.context.fixture },
    lines: fixture.lines.map(({ model_id, quantity, role }) => ({ role, quantity, model_id })),
    intent: fixture.intent,
    requestKey: requestKey.toUpperCase()
  });
  assert.equal(first.requestKey, requestKey);
  assert.equal(first.retentionDays, 14);
  assert.deepEqual(first.lines, fixture.lines);
  assert.deepEqual(first.fingerprint, reordered.fingerprint);
  assert.notDeepEqual(first.sealedContext, reordered.sealedContext);
  assert.notDeepEqual(first.fingerprint, (await prepare({ ...fixture, lines: [...fixture.lines].reverse() })).fingerprint);
  assert.notDeepEqual(first.fingerprint, (await prepare({ ...fixture, requestKey: randomUUID() })).fingerprint);
  assert.notDeepEqual(first.fingerprint, (await prepare({
    ...fixture, context: { ...fixture.context, noteCode: "synthetic-configuration" }
  })).fingerprint);
});

test("blocks tampered, truncated, wrongly addressed and wrongly keyed sealed context", async () => {
  const stored = await prepare(fixture);
  assert.deepEqual(codec.openContext(stored), fixture.context);
  assert.equal(stored.sealedContext.includes(Buffer.from(JSON.stringify(fixture.context))), false);
  assert.equal(stored.fingerprint.byteLength, 32);
  const buffer = stored.sealedContext;
  for (const offset of [0, 2, 15, buffer.length - 1]) {
    const modified = Buffer.from(buffer);
    modified[offset] ^= 1;
    assert.throws(() => codec.openContext({ ...stored, sealedContext: modified }), invalidSeal);
  }
  assert.throws(() => codec.openContext({ ...stored, sealedContext: buffer.subarray(0, -1) }), invalidSeal);
  assert.throws(() => codec.openContext({ ...stored, requestKey: randomUUID() }), invalidSeal);
  assert.throws(() => codec.openContext({ ...stored, intent: "technical" }), invalidSeal);
  const otherCodec = createSyntheticIntakeCodec({ ...options, encryptionKey: Buffer.alloc(32, 71) });
  assert.throws(() => otherCodec.openContext(stored), invalidSeal);
});

test("rejects unknown fields and unapproved model, role and synthetic context values", async () => {
  for (const [overwrite, label] of [
    [{ requestKey: "bad" }, "request identity"],
    [{ intent: "live" }, "unsupported intent"],
    [{ email: "sample@example.invalid" }, "contact fields"],
    [{ context: { ...fixture.context, freeText: "synthetic marker" } }, "unknown context fields"],
    [{ context: { ...fixture.context, noteCode: "arbitrary note" } }, "arbitrary note values"],
    [{ lines: [fixture.lines[0], fixture.lines[0]] }, "duplicate model"],
    [{ lines: [{ ...fixture.lines[0], model_id: "unapproved" }] }, "unapproved model"],
    [{ lines: [{ ...fixture.lines[0], quantity: "1" }] }, "string quantity"],
    [{ lines: [{ ...fixture.lines[0], quantity: 100 }] }, "quantity bound"],
    [{ lines: [{ ...fixture.lines[0], role: null }] }, "role value"],
    [{ lines: [{ ...fixture.lines[0], notes: "synthetic marker" }] }, "unknown line fields"],
    [{ intent: "quote", lines: [] }, "empty RFQ"],
    [{ lines: modelIds.map(model_id => ({ model_id, quantity: 1, role: "required" })) }, "line count"]
  ]) {
    await assert.rejects(prepare({ ...fixture, ...overwrite }), invalid, label);
  }
  assert.deepEqual((await prepare({ ...fixture, intent: "showroom", lines: [] })).lines, []);
});

test("rejects repeated JSON member names including escaped aliases", async () => {
  const duplicates = [
    JSON.stringify(fixture).replace('"intent":', '"intent":"quote","intent":'),
    JSON.stringify(fixture).replace('"model_id":', '"mod\\u0065l_id":"ignored","model_id":'),
    JSON.stringify(fixture).replace('"noteCode":', '"noteCode":"ignored","noteCode":')
  ];
  for (const body of duplicates) await assert.rejects(codec.prepare(Buffer.from(body), contentType), invalid);
  const escapedName = JSON.stringify(fixture).replace('"noteCode":', '"note\\u0043ode":');
  assert.deepEqual((await codec.prepare(Buffer.from(escapedName), contentType)).fingerprint, (await prepare(fixture)).fingerprint);
});

test("bounds streamed UTF-8 input before consuming subsequent chunks", async () => {
  const bytes = json(fixture);
  const pieces = [bytes.subarray(0, 9), bytes.subarray(9, 31), bytes.subarray(31)];
  assert.deepEqual((await codec.prepare(ReadableStream.from(pieces), 'Application/JSON; charset="UTF-8"')).lines, fixture.lines);
  const maximum = Buffer.concat([bytes, Buffer.alloc(SYNTHETIC_BODY_LIMIT - bytes.length, 32)]);
  assert.equal((await codec.prepare(maximum, contentType)).requestKey, requestKey);
  let ended = false;
  let thirdChunkRead = false;
  async function* overflow() {
    try {
      yield Buffer.alloc(SYNTHETIC_BODY_LIMIT, 32);
      yield Buffer.of(32);
      thirdChunkRead = true;
      yield Buffer.of(32);
    } finally {
      ended = true;
    }
  }
  await assert.rejects(codec.prepare(overflow(), contentType), { status: 413, code: "synthetic_request_too_large" });
  assert.equal(ended, true);
  assert.equal(thirdChunkRead, false);
  await assert.rejects(codec.prepare(Buffer.from([0xf0, 0x9f]), contentType), invalid);
  await assert.rejects(codec.prepare(Buffer.from('{"requestKey":'), contentType), invalid);
  await assert.rejects(codec.prepare(bytes, "text/plain"), { status: 415, code: "synthetic_json_required" });
  await assert.rejects(codec.prepare(bytes, "application/json; charset=iso-8859-1"), { status: 415 });
});

test("validates configuration and uses copied key material", async () => {
  assert.throws(() => createSyntheticIntakeCodec({ ...options, retentionDays: 366 }), TypeError);
  assert.throws(() => createSyntheticIntakeCodec({ ...options, allowedModelIds: "sample-model-1" }), TypeError);
  assert.throws(() => createSyntheticIntakeCodec({ ...options, encryptionKey: Buffer.from(options.fingerprintKey) }), TypeError);
  const encryptionKey = Buffer.alloc(32, 43);
  const fingerprintKey = Buffer.alloc(32, 41);
  const isolated = createSyntheticIntakeCodec({ ...options, fingerprintKey, encryptionKey });
  const first = await isolated.prepare(json(fixture), contentType);
  fingerprintKey.fill(0);
  encryptionKey.fill(0);
  assert.deepEqual((await isolated.prepare(json(fixture), contentType)).fingerprint, first.fingerprint);
  assert.deepEqual(isolated.openContext(first), fixture.context);
});
