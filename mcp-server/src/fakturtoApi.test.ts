import { afterEach, describe, expect, it } from "vitest";
import { FakturtoApi } from "./fakturtoApi.js";
import { firstToken, json, mockApi, nextToken, requestBody, testEmail, testPassword } from "./mockApi.js";

let mock: Awaited<ReturnType<typeof mockApi>> | undefined;

afterEach(async () => {
  await mock?.close();
  mock = undefined;
});

describe("Fakturto REST seja", () => {
  it("se prijavi enkrat in po sočasnih 401 enkrat osveži sejo", async () => {
    let login = 0;
    let refresh = 0;
    let oldRequests = 0;
    mock = await mockApi(async (req, res) => {
      if (req.url === "/api/auth/login") {
        login++;
        expect(req.method).toBe("POST");
        expect(await requestBody(req)).toEqual({ email: testEmail, password: testPassword });
        res.setHeader("Set-Cookie", ["other=unused; HttpOnly", "refresh_token=first; HttpOnly"]);
        return json(res, 200, { accessToken: firstToken });
      }
      if (req.url === "/api/auth/refresh") {
        refresh++;
        expect(req.method).toBe("POST");
        expect(req.headers.cookie).toBe("refresh_token=first");
        res.setHeader("Set-Cookie", "refresh_token=next; HttpOnly");
        return json(res, 200, { accessToken: nextToken });
      }
      expect(req.headers.cookie).toBeUndefined();
      if (req.headers.authorization === `Bearer ${firstToken}`) {
        oldRequests++;
        return json(res, 401, {});
      }
      expect(req.headers.authorization).toBe(`Bearer ${nextToken}`);
      json(res, 200, { items: [] });
    });
    const api = new FakturtoApi(mock.env);
    expect(await Promise.all([api.call("/api/clients"), api.call("/api/invoices")]))
      .toEqual([{ items: [] }, { items: [] }]);
    expect({ login, refresh, oldRequests }).toEqual({ login: 1, refresh: 1, oldRequests: 2 });
  });

  it("ne sledi preusmeritvi prijave, tudi če vodi na isti izvor", async () => {
    const paths: string[] = [];
    mock = await mockApi((req, res) => {
      paths.push(req.url ?? "");
      res.writeHead(307, { Location: "/unexpected" }).end();
    });
    await expect(new FakturtoApi(mock.env).call("/api/clients")).rejects.toThrow("Povezava");
    expect(paths).toEqual(["/api/auth/login"]);
  });

  it.each([400, 403, 404, 409, 502])("ohrani HTTP status %s brez telesa napake", async (status) => {
    mock = await mockApi((req, res) => {
      if (req.url === "/api/auth/login") {
        res.setHeader("Set-Cookie", "refresh_token=synthetic; HttpOnly");
        return json(res, 200, { accessToken: firstToken });
      }
      json(res, status, { error: `${testEmail} ${testPassword} ${firstToken}` });
    });
    const outcome = new FakturtoApi(mock.env).call("/api/invoices/test");
    await expect(outcome).rejects.toMatchObject({ status });
    await expect(outcome).rejects.not.toThrow(testPassword);
  });

  it.each(["https://fakturto.example.test", "http://localhost", "http://user:secret@127.0.0.1", "http://127.0.0.1/api"])(
    "zavrne nedovoljen izvor %s",
    (origin) => {
      expect(() => new FakturtoApi({
        FAKTURTO_API_URL: origin,
        FAKTURTO_EMAIL: testEmail,
        FAKTURTO_PASSWORD: testPassword,
      })).toThrow("FAKTURTO_API_URL");
    },
  );

  it.each([401, 500, "disconnect"] as const)("po izidu %s ne ponovi zapisa", async (outcome) => {
    const paths: string[] = [];
    mock = await mockApi((req, res) => {
      paths.push(req.url ?? "");
      if (req.url === "/api/auth/login") {
        res.setHeader("Set-Cookie", "refresh_token=synthetic; HttpOnly");
        return json(res, 200, { accessToken: firstToken });
      }
      if (outcome === "disconnect") return void res.destroy();
      json(res, outcome, { error: testPassword });
    });
    const api = new FakturtoApi(mock.env);
    await expect(api.call("/api/invoices/test/mark-paid", { paidOn: "2020-01-01" }))
      .rejects.toThrow(outcome === 401 ? "Prijava" : "Izid zapisa ni potrjen");
    expect(paths).toEqual(["/api/auth/login", "/api/invoices/test/mark-paid"]);
  });
});
