// Runs the offline PostgreSQL candidate against synthetic data in an in-memory PGlite database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { createSyntheticIntakeCodec } from "../backend/intake/request-codec.mjs";

const runtime = process.env.VEEKAY_PGLITE_ENTRY;
assert.ok(runtime, "Set VEEKAY_PGLITE_ENTRY to the temporary PGlite dist/index.js path");
const { PGlite } = await import(pathToFileURL(resolve(runtime)));
const db = await PGlite.create();
const migration = new URL("../backend/intake/001-storage.sql", import.meta.url);
const writer = "veekay_intake_writer";
const dispatcher = "veekay_intake_dispatcher";
const operator = "veekay_intake_operator";
const janitor = "veekay_intake_janitor";
const guest = "veekay_fixture_guest";

before(async () => {
  await db.exec(await readFile(migration, "utf8"));
  await db.exec("CREATE ROLE veekay_fixture_guest NOLOGIN");
  const result = await rows("SELECT current_setting('server_version') AS version");
  console.log(`Local PostgreSQL version ${result[0].version} (PGlite)`);
});
beforeEach(() => db.exec("TRUNCATE veekay_intake.enquiry CASCADE"));
after(() => db.close());

async function rows(sql, parameters = []) {
  return (await db.query(sql, parameters)).rows;
}

async function asRole(role, sql, parameters) {
  await db.exec(`SET ROLE ${role}`);
  try {
    return await rows(sql, parameters);
  } finally {
    await db.exec("RESET ROLE");
  }
}

const equipment = [
  { model_id: "model-one", quantity: 2, role: "required" },
  { model_id: "model-two", quantity: 1, role: "alternative" }
];
const submit = ({
  key = randomUUID(), fingerprint = "bc".repeat(32), intent = "quote",
  lines = equipment, context = "fe".repeat(49), retention = 30
} = {}) => asRole(writer, `
  SELECT * FROM veekay_intake.accept_enquiry(
    $1::uuid, decode($2, 'hex'), $3, $4::jsonb, decode($5, 'hex'), $6
  )
`, [key, fingerprint, intent, JSON.stringify(lines), context, retention]);

const oneRow = async (sql, parameters) => (await rows(sql, parameters))[0];
const claim = () => asRole(dispatcher, "SELECT * FROM veekay_intake.claim_dispatch()");
const complete = (dispatch, result) => asRole(dispatcher,
  "SELECT veekay_intake.finish_dispatch($1, $2, $3) AS finished", [dispatch.dispatch_id, dispatch.token, result]);
const transition = (receipt, actor, state) => asRole(operator,
  "SELECT veekay_intake.advance_enquiry($1, $2, $3) AS advanced", [receipt, actor, state]);
const stateOf = id => oneRow("SELECT state, attempts, failure_code FROM veekay_intake.outbox WHERE id = $1", [id]);

test("valid multi-product enquiries commit their receipt, item order and one desk assignment", async () => {
  const key = randomUUID();
  const [first] = await submit({ key });
  assert.equal(first.reused, false);
  assert.deepEqual(await submit({ key }), [{ receipt: first.receipt, reused: true }]);
  await assert.rejects(submit({ key, fingerprint: "9a".repeat(32) }), { code: "23505" });
  const items = await asRole(operator, `
    SELECT model_id, quantity, role FROM veekay_intake.operator_lines WHERE receipt = $1 ORDER BY position
  `, [first.receipt]);
  assert.deepEqual(items, equipment);
  assert.deepEqual(await rows("SELECT receipt, state, desk FROM veekay_intake.outbox"), [
    { receipt: first.receipt, state: "pending", desk: "sales" }
  ]);
  const [visit] = await submit({ intent: "showroom", lines: [] });
  assert.deepEqual(await oneRow("SELECT desk FROM veekay_intake.outbox WHERE receipt = $1", [visit.receipt]), { desk: "showroom" });
});

test("the synthetic request codec feeds the real writer and preserves replay identity", async () => {
  const codec = createSyntheticIntakeCodec({
    allowedModelIds: equipment.map(line => line.model_id),
    fingerprintKey: Buffer.alloc(32, 14), encryptionKey: Buffer.alloc(32, 21), retentionDays: 15
  });
  const body = {
    requestKey: randomUUID(), intent: "quote", lines: equipment,
    context: { fixture: "sheet-signage", noteCode: "synthetic-fit-check" }
  };
  const prepare = json => codec.prepare(Buffer.from(JSON.stringify(json)), "application/json");
  const persist = prepared => asRole(writer,
    "SELECT * FROM veekay_intake.accept_enquiry($1, decode($2, 'hex'), $3, $4::jsonb, decode($5, 'hex'), $6)", [
      prepared.requestKey, prepared.fingerprint.toString("hex"), prepared.intent,
      JSON.stringify(prepared.lines), prepared.sealedContext.toString("hex"), prepared.retentionDays
    ]);
  const first = await prepare(body);
  const replay = await prepare(body);
  const [{ receipt }] = await persist(first);
  assert.deepEqual(await persist(replay), [{ receipt, reused: true }]);
  const changed = await prepare({ ...body, context: { ...body.context, noteCode: "synthetic-configuration" } });
  await assert.rejects(persist(changed), { code: "23505" });
  const stored = await oneRow(
    "SELECT request_key, intent, encode(sealed_context, 'hex') AS sealed FROM veekay_intake.enquiry WHERE receipt = $1", [receipt]);
  assert.equal(stored.sealed, first.sealedContext.toString("hex"));
  assert.deepEqual(codec.openContext({
    requestKey: stored.request_key, intent: stored.intent, sealedContext: Buffer.from(stored.sealed, "hex")
  }), body.context);
});

test("storage rejects unsafe shapes and accepts no more than eight independently identified lines", async () => {
  const lines = Array.from({ length: 8 }, (_, index) => ({ ...equipment[0], model_id: `test-${index + 1}` }));
  const invalid = [
    { key: "a0000000-0000-0000-8000-000000000000" },
    { fingerprint: "ab" }, { retention: 0 }, { context: "ab" }, { intent: "inbox" }, { intent: null },
    { lines: {} }, { lines: [] }, { lines: [null] }, { lines: [equipment[0], equipment[0]] },
    { lines: [...lines, { ...equipment[0], model_id: "overflow" }] },
    { lines: [{ ...equipment[0], quantity: "1" }] },
    { lines: [{ ...equipment[0], quantity: 1.5 }] },
    { lines: [{ ...equipment[0], quantity: 100 }] },
    { lines: [{ ...equipment[0], model_id: "model-one\n" }] },
    { lines: [{ ...equipment[0], notes: "fixture text" }] },
    { lines: [{ ...equipment[0], role: null }] },
  ];
  for (const fixture of invalid) {
    await assert.rejects(submit(fixture), { code: "22023" }, JSON.stringify(fixture));
  }
  assert.equal((await oneRow("SELECT count(*) AS count FROM veekay_intake.enquiry")).count, 0);
  assert.equal((await submit({ lines })).length, 1);
  assert.equal((await oneRow("SELECT count(*) AS count FROM veekay_intake.equipment_line")).count, 8);
});

test("a write failure after inserting the receipt and lines rolls back the submission", async () => {
  await db.exec(`
    CREATE FUNCTION veekay_intake.fixture_abort() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'fixture notification write failure'; END $$;
    CREATE TRIGGER fixture_abort BEFORE INSERT ON veekay_intake.outbox
      FOR EACH ROW EXECUTE FUNCTION veekay_intake.fixture_abort();
  `);
  const key = randomUUID();
  try {
    await assert.rejects(submit({ key }), { code: "P0001" });
    assert.deepEqual(await oneRow(`
      SELECT (SELECT count(*) FROM veekay_intake.enquiry) AS enquiries,
             (SELECT count(*) FROM veekay_intake.equipment_line) AS lines,
             (SELECT count(*) FROM veekay_intake.outbox) AS notifications
    `), { enquiries: 0, lines: 0, notifications: 0 });
  } finally {
    await db.exec("DROP TRIGGER fixture_abort ON veekay_intake.outbox; DROP FUNCTION veekay_intake.fixture_abort()");
  }
  assert.equal((await submit({ key }))[0].reused, false);
});

test("an expired dispatch lease is recovered with its stable ID and a new token", async () => {
  const [enquiry] = await submit({ intent: "compatibility" });
  const [lease] = await claim();
  assert.equal(lease.receipt, enquiry.receipt);
  assert.equal(lease.desk, "service");
  assert.deepEqual(await claim(), []);
  await rows("UPDATE veekay_intake.outbox SET lease_until = clock_timestamp() - interval '1 second' WHERE id = $1",
    [lease.dispatch_id]);
  const [recovered] = await claim();
  assert.equal(recovered.dispatch_id, lease.dispatch_id);
  assert.notEqual(recovered.token, lease.token);
  assert.deepEqual(await complete(lease, true), [{ finished: false }]);
  assert.deepEqual(await complete(recovered, true), [{ finished: true }]);
  assert.deepEqual(await complete(recovered, true), [{ finished: false }]);
  assert.deepEqual(await stateOf(lease.dispatch_id), { state: "sent", attempts: 2, failure_code: null });
});

test("dispatch backoff and attempt caps prevent a tight retry loop", async () => {
  await submit();
  const [first] = await claim();
  assert.deepEqual(await complete(first, false), [{ finished: true }]);
  assert.deepEqual(await stateOf(first.dispatch_id), { state: "pending", attempts: 1, failure_code: "dispatch_failed" });
  assert.deepEqual(await claim(), []);
  for (let attempt = 2; attempt <= 5; attempt++) {
    await rows("UPDATE veekay_intake.outbox SET available_at = clock_timestamp() WHERE id = $1", [first.dispatch_id]);
    const [lease] = await claim();
    assert.equal(lease.dispatch_id, first.dispatch_id);
    assert.deepEqual(await complete(lease, false), [{ finished: true }]);
    assert.deepEqual(await claim(), []);
  }
  assert.deepEqual(await stateOf(first.dispatch_id), { state: "failed", attempts: 5, failure_code: "dispatch_failed" });
});

test("an unacknowledged final attempt becomes a visible delivery failure", async () => {
  await submit();
  const [first] = await claim();
  await rows(`UPDATE veekay_intake.outbox SET attempts = 5, lease_until = clock_timestamp() - interval '1 second'
    WHERE id = $1`, [first.dispatch_id]);
  assert.deepEqual(await claim(), []);
  assert.deepEqual(await stateOf(first.dispatch_id), { state: "failed", attempts: 5, failure_code: "lease_expired" });
});

test("operator state changes are constrained and attributed without returning buyer data", async () => {
  const [{ receipt }] = await submit();
  const actor = randomUUID();
  assert.deepEqual(await transition(receipt, actor, "resolved"), [{ advanced: false }]);
  assert.deepEqual(await transition(receipt, null, "assigned"), [{ advanced: false }]);
  assert.deepEqual(await transition(receipt, actor, "assigned"), [{ advanced: true }]);
  assert.deepEqual(await transition(receipt, actor, "assigned"), [{ advanced: false }]);
  assert.deepEqual(await transition(receipt, actor, "resolved"), [{ advanced: true }]);
  const [entry] = await asRole(operator, "SELECT * FROM veekay_intake.operator_queue");
  assert.equal(entry.status, "resolved");
  assert.equal("sealed_context" in entry, false);
  assert.equal("request_key" in entry, false);
  assert.deepEqual(await rows("SELECT actor_id, to_status FROM veekay_intake.operator_event ORDER BY id"), [
    { actor_id: actor, to_status: "assigned" }, { actor_id: actor, to_status: "resolved" }
  ]);
});

test("database roles are scoped to their server-owned operations", async () => {
  await submit();
  for (const role of [writer, dispatcher, operator, janitor, guest]) {
    await assert.rejects(asRole(role, "SELECT sealed_context FROM veekay_intake.enquiry"), { code: "42501" });
  }
  const denied = [
    [writer, "SELECT * FROM veekay_intake.operator_queue"],
    [operator, "SELECT * FROM veekay_intake.claim_dispatch()"],
    [operator, "UPDATE veekay_intake.enquiry SET status = 'resolved'"],
    [guest, "SELECT * FROM veekay_intake.claim_dispatch()"],
    [dispatcher, "SELECT veekay_intake.purge_expired(1)"],
  ];
  for (const [role, sql] of denied) await assert.rejects(asRole(role, sql), { code: "42501" });
  assert.deepEqual(await asRole(operator, `SELECT
    has_table_privilege('veekay_intake.operator_queue', 'SELECT') AS can_read,
    has_table_privilege('veekay_intake.operator_queue', 'UPDATE') AS can_write`
  ), [{ can_read: true, can_write: false }]);
  assert.ok((await rows("SELECT rolcanlogin FROM pg_roles WHERE rolname LIKE 'veekay_intake_%'"))
    .every(role => role.rolcanlogin === false));
});

test("retention hides expired rows and caps each purge while deleting linked records", async () => {
  const [{ receipt: expired }] = await submit();
  const [{ receipt: live }] = await submit();
  await transition(expired, randomUUID(), "assigned");
  await rows(`UPDATE veekay_intake.enquiry
    SET received_at = clock_timestamp() - interval '2 days', expires_at = clock_timestamp() - interval '1 day'
    WHERE receipt = $1`, [expired]);
  assert.deepEqual(await asRole(operator, "SELECT receipt FROM veekay_intake.operator_queue"), [{ receipt: live }]);
  assert.ok((await asRole(operator, "SELECT receipt FROM veekay_intake.operator_lines")).every(line => line.receipt === live));
  const [dispatch] = await claim();
  assert.equal(dispatch.receipt, live);
  await assert.rejects(asRole(janitor, "SELECT veekay_intake.purge_expired(201)"), { code: "22023" });
  assert.deepEqual(await asRole(janitor, "SELECT veekay_intake.purge_expired(1) AS removed"), [{ removed: 1 }]);
  for (const table of ["enquiry", "equipment_line", "outbox", "operator_event"]) {
    assert.equal((await oneRow(`SELECT count(*) AS count FROM veekay_intake.${table} WHERE receipt = $1`, [expired])).count, 0);
  }
});
