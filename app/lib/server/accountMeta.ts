// Partnership & details saved per account (app_settings.accounts_exchange_meta). Only these fields are stored, each
// checked: the browser used to be able to save anything under any key.

const TEXT = ["partnershipName", "remark", "city"] as const;
const NUM = ["userPart", "ourPart", "creditPts", "casinoPts", "sportsPts", "thirdPartyPts"] as const;

export type StoredMeta = Partial<Record<(typeof TEXT)[number], string> & Record<(typeof NUM)[number], number>>;

/** The storable part of a meta object from the browser, or an error sentence. Unknown keys are dropped. */
export function cleanMeta(input: unknown): { meta: StoredMeta } | { error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "Missing account ID or meta data" };
  const src = input as Record<string, unknown>;
  const meta: StoredMeta = {};
  for (const k of TEXT) {
    if (src[k] === undefined || src[k] === null) continue;
    meta[k] = String(src[k]).slice(0, 200);
  }
  for (const k of NUM) {
    if (src[k] === undefined || src[k] === null || src[k] === "") continue;
    const v = Number(src[k]);
    if (!Number.isFinite(v) || v < 0 || v > 1e12) return { error: "Numbers must be 0 or more" };
    meta[k] = v;
  }
  for (const k of ["userPart", "ourPart"] as const) {
    if (meta[k] !== undefined && meta[k]! > 100) return { error: "User Part / Our Part must be between 0 and 100" };
  }
  if ((meta.userPart ?? 0) + (meta.ourPart ?? 0) > 100) return { error: "User Part + Our Part cannot be more than 100" };
  return { meta };
}
