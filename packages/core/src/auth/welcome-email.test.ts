import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn(async (_message: { to: string; subject: string }) => ({}));

vi.mock("../email/transport.ts", () => ({
  emailFrom: () => "ManiCepte <noreply@example.test>",
  emailReplyTo: () => "destek@example.test",
  getSmtpTransport: () => ({ sendMail }),
}));
vi.mock("../config/app-url.ts", () => ({ requireAppUrl: () => "https://example.test" }));

const { sendWelcomeEmailIfNewUser } = await import("./send-credential-email.ts");

describe("sendWelcomeEmailIfNewUser", () => {
  beforeEach(() => sendMail.mockClear());

  it("yeni ve e-postalı hesaba bir kez gönderir", async () => {
    await sendWelcomeEmailIfNewUser({ isNewUser: true, user: { email: "a@example.test" } });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0].subject).toBe("ManiCepte'ye hoş geldin");
  });

  it("mevcut hesaba ve e-postasız hesaba göndermez", async () => {
    await sendWelcomeEmailIfNewUser({ isNewUser: false, user: { email: "a@example.test" } });
    await sendWelcomeEmailIfNewUser({ isNewUser: true, user: { email: null } });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("gönderim hatası girişe yansımaz", async () => {
    sendMail.mockRejectedValueOnce(new Error("smtp down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      sendWelcomeEmailIfNewUser({ isNewUser: true, user: { email: "a@example.test" } }),
    ).resolves.toBeUndefined();
    log.mockRestore();
  });
});
