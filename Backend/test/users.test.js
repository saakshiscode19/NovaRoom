import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { User } from "../src/models/user.model.js";
import { login, getAllActivity } from "../src/controllers/users.controller.js";

const call = async (handler, req) => {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler(req, res);
    return res;
};

test("login needs the right password", async (t) => {
    const password = await bcrypt.hash("right", 4);
    t.mock.method(User, "findOne", async () => ({ password, save: async () => {} }));
    const good = await call(login, { body: { username: "a", password: "right" } });
    assert.equal(good.code, 200);
    assert.ok(good.body.token);
    const bad = await call(login, { body: { username: "a", password: "wrong" } });
    assert.equal(bad.code, 401);
    assert.equal(bad.body.token, undefined);
});

test("history needs a real token, not a database query", async (t) => {
    const find = t.mock.method(User, "findOne", async () => ({ username: "a" }));
    assert.equal((await call(getAllActivity, { query: { token: { $ne: null } } })).code, 401);
    assert.equal(find.mock.callCount(), 0);
});
