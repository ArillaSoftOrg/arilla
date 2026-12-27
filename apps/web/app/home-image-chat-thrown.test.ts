import { ERROR_CATALOG } from "@arilla/core/errors";
import { describe, expect, it } from "vitest";
import { IMAGE_CHAT_ERROR_COPY, messageForThrownSend } from "./home-image-chat.ts";

describe("messageForThrownSend", () => {
  it("eski sayfadan gelen gönderimde yenilemeyi söyler", () => {
    // Next istemcisinin fırlattığı hata metni.
    const thrown = new Error('Server Action "40bb39e8" was not found on the server.');
    thrown.name = "UnrecognizedActionError";
    expect(messageForThrownSend(thrown)).toBe(ERROR_CATALOG.deployment_mismatch.message);
  });

  it("diğer hatalarda genel metni korur", () => {
    expect(messageForThrownSend(new Error("boom"))).toBe(IMAGE_CHAT_ERROR_COPY.error);
  });
});
