import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";

export const testEmail = "mcp@example.test";
export const testPassword = "synthetic-password-for-tests";
export const clientId = "0b4d2155-6499-4054-b0fe-7ef475a3cbd8";
export const invoiceId = "9c00af21-70af-4278-96d1-3f4c3562fa03";
export const firstToken = "synthetic.jwt.first";
export const nextToken = "synthetic.jwt.next";

export function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export async function requestBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function mockApi(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) {
  const server = createServer((req, res) => {
    Promise.resolve().then(() => handler(req, res)).catch(() => {
      res.destroy();
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Manjka naslov testnega API-ja.");
  return {
    env: {
      FAKTURTO_API_URL: `http://127.0.0.1:${address.port}`,
      FAKTURTO_EMAIL: testEmail,
      FAKTURTO_PASSWORD: testPassword,
    },
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
