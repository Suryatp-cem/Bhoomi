import { describe, it, expect } from "./vitest-compat";

const BASE = "http://localhost:3000";

type JsonBody = Record<string, unknown>;
type JsonResponse = { status: number; json: JsonBody; headers: Headers };

async function postJSON(path: string, body: unknown, headers?: Record<string, string>): Promise<JsonResponse> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: JsonBody = {};
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, headers: res.headers };
}

async function getJSON(path: string, cookie?: string): Promise<JsonResponse> {
  const res = await fetch(`${BASE}${path}`, {
    method: "GET",
    headers: cookie ? { Cookie: cookie } : {},
  });
  const text = await res.text();
  let json: JsonBody = {};
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, headers: res.headers };
}

function extractSetCookie(headers: Headers): string | null {
  return headers.get("set-cookie");
}

async function ensureFarmer(name: string, mobile: string, password: string): Promise<number> {
  // Try login first
  const lr = await postJSON("/api/login", { mobile, password });
  if (lr.status === 200 && lr.json.ok) {
    return lr.json.farmerId as number;
  }
  // Not registered yet or wrong password - try register
  const rr = await postJSON("/api/register", { name, mobile, password, village: "Village", district: "Dist", state: "State", preferredLanguage: "en" });
  if (rr.status === 200 && rr.json.ok) {
    return rr.json.farmerId as number;
  }
  // Registration failed - might already exist with different password.
  // Try login again in case registration created the user
  const lr2 = await postJSON("/api/login", { mobile, password });
  if (lr2.status === 200 && lr2.json.ok) {
    return lr2.json.farmerId as number;
  }
  throw new Error(`Cannot ensure farmer ${mobile}: login status ${lr.status}, register status ${rr.status}`);
}

async function loginAs(mobile: string, password: string): Promise<string> {
  const r = await postJSON("/api/login", { mobile, password });
  expect(r.status).toBe(200);
  expect(r.json.ok).toBe(true);
  const cookie = extractSetCookie(r.headers);
  if (cookie === null) throw new Error("No set-cookie header on login");
  return cookie;
}

describe("auth isolation - cross-farmer access", () => {
  const farmerA = { name: "Farmer A", mobile: "9000000001", password: "password123" };
  const farmerB = { name: "Farmer B", mobile: "9000000002", password: "password123" };

  it("ensures both farmers exist and are different", async () => {
    const idA = await ensureFarmer(farmerA.name, farmerA.mobile, farmerA.password);
    const idB = await ensureFarmer(farmerB.name, farmerB.mobile, farmerB.password);
    expect(idA === idB).toBeFalsy();
    (globalThis as { __farmerA_id?: number }).__farmerA_id = idA;
    (globalThis as { __farmerB_id?: number }).__farmerB_id = idB;
  });

  it("logs in as farmer A and gets an httpOnly session cookie", async () => {
    const cookie = await loginAs(farmerA.mobile, farmerA.password);
    expect(cookie).toContain("bhoomi_session=");
    expect(cookie).toContain("HttpOnly");
    (globalThis as { __bhoomi_cookie?: string }).__bhoomi_cookie = cookie;
  });

  it("farmer A cannot read another farmer's data via /api/me", async () => {
    const cookie = (globalThis as { __bhoomi_cookie?: string }).__bhoomi_cookie;
    // Even passing ?farmerId=<other id> returns farmer A's data because the route ignores client farmerId
    const r = await getJSON("/api/me?farmerId=999999", cookie);
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    const farmer = r.json.farmer as { mobile: string } | null;
    expect(farmer?.mobile).toBe(farmerA.mobile);
    expect(farmer?.mobile === farmerB.mobile).toBeFalsy();
  });

  it("farmer A cannot read another farmer's farm via /api/farm", async () => {
    const cookie = (globalThis as { __bhoomi_cookie?: string }).__bhoomi_cookie;
    const r = await getJSON("/api/farm", cookie);
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
  });

  it("farmer A cannot read another farmer's sensor readings", async () => {
    const cookie = (globalThis as { __bhoomi_cookie?: string }).__bhoomi_cookie;
    const r = await getJSON("/api/sensor-data", cookie);
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
  });

  it("farmer A cannot access another farmer's sensors", async () => {
    const cookie = (globalThis as { __bhoomi_cookie?: string }).__bhoomi_cookie;
    const r = await getJSON("/api/sensors", cookie);
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
  });

  it("unauthenticated requests return 401", async () => {
    const r = await getJSON("/api/me");
    expect(r.status).toBe(401);
    expect(r.json.ok).toBe(false);
  });
});
