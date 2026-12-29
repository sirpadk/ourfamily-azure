import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
export const token = () => randomBytes(32).toString("base64url");
export const same = (a: string, b: string) =>
  timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
export const keyed = (secret: string, parts: (string | number)[]) =>
  // JSON keeps the boundaries between fields, so no two inputs collide.
  createHmac("sha256", secret).update(JSON.stringify(parts)).digest();
// 48 bits reduced to six digits. The bias is below one in a hundred million.
export const oneTimeCode = (
  secret: string,
  p: { email: string; name: string; approvedAt: number },
) =>
  String(
    keyed(secret, ["one-time-code/1", p.email, p.name, p.approvedAt]).readUIntBE(
      0,
      6,
    ) % 1_000_000,
  ).padStart(6, "0");

const cost = { N: 65536, r: 8, p: 2 };
const derive = (password: string, salt: Buffer, { N, r, p } = cost) =>
  new Promise<Buffer>((done, fail) =>
    scrypt(
      password.normalize("NFKC"),
      salt,
      32,
      { N, r, p, maxmem: 256 * N * r },
      (e, k) => (e ? fail(e) : done(k)),
    ),
  );
export async function hashPassword(password: string) {
  const salt = randomBytes(16),
    { N, r, p } = cost;
  const key = await derive(password, salt);
  return ["scrypt", N, r, p, salt.toString("base64"), key.toString("base64")].join(
    "$",
  );
}
const nobody = [
  "scrypt",
  cost.N,
  cost.r,
  cost.p,
  randomBytes(16).toString("base64"),
  randomBytes(32).toString("base64"),
].join("$");
// An unknown person costs the same work as a known one.
export async function checkPassword(password: string, stored?: string) {
  const [, N, r, p, salt, key] = (stored || nobody).split("$");
  const got = await derive(password, Buffer.from(salt, "base64"), {
    N: +N,
    r: +r,
    p: +p,
  });
  return timingSafeEqual(got, Buffer.from(key, "base64")) && !!stored;
}
