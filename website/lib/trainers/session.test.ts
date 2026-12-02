import { describe, it, expect, vi, beforeEach } from "vitest";

const getPayload = vi.fn();
const cookiesGet = vi.fn();
const verify = vi.fn();

vi.mock("payload", () => ({ getPayload: (...args: unknown[]) => getPayload(...args) }));
vi.mock("@/payload.config", () => ({ default: {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookiesGet }) }));
vi.mock("@/lib/trainers/auth", () => ({
  TRAINER_SESSION_COOKIE_NAME: "trainer-sessie",
  verifyTrainerSessionCookie: (...args: unknown[]) => verify(...args),
}));

import { haalIngelogdeTrainer } from "./session";

describe("haalIngelogdeTrainer", () => {
  beforeEach(() => {
    getPayload.mockReset();
    cookiesGet.mockReset();
    verify.mockReset();
  });

  it("geeft null zonder sessiecookie en initialiseert Payload dan niet", async () => {
    cookiesGet.mockReturnValue(undefined);
    expect(await haalIngelogdeTrainer()).toBeNull();
    expect(getPayload).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("verifieert de cookie via Payload als die er is", async () => {
    const trainer = { id: 1, name: "T", email: "t@x.nl", mondayTrainerboardId: "1", mondayUitvoerderItemId: "2", actief: true };
    const payload = { secret: "s" };
    cookiesGet.mockReturnValue({ value: "jwt" });
    getPayload.mockResolvedValue(payload);
    verify.mockResolvedValue({ trainer, cookieAanwezig: true, reden: null });

    expect(await haalIngelogdeTrainer()).toEqual(trainer);
    expect(verify).toHaveBeenCalledWith(payload, "jwt");
  });
});
