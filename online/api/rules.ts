// Shared input rules. The owner script uses the same ones.
import { z } from "zod";
export const email = z
  .string()
  .max(400)
  .transform((s) => s.normalize("NFKC").trim().toLowerCase())
  .pipe(
    z
      .string()
      .max(254)
      .regex(/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  );
// Letters, marks and name punctuation only: no control, direction or markup characters.
export const personName = z
  .string()
  .max(400)
  .transform((s) => s.normalize("NFC").trim().replace(/\s+/gu, " "))
  .pipe(
    z
      .string()
      .min(2)
      .max(80)
      .regex(/^\p{L}[\p{L}\p{M} '’`״׳".,\-־]*$/u),
  );
// Free text of a visitor for the owner. Control and direction characters become spaces.
export const about = z
  .string()
  .max(2000)
  .transform((s) => s.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim())
  .pipe(z.string().max(300));
export const password = z.string().min(12).max(200);
export const code = z
  .string()
  .max(40)
  .transform((s) => s.replace(/\s/g, ""))
  .pipe(z.string().regex(/^[0-9]{6}$/));
