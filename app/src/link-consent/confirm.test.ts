import { expect, test, vi } from "vitest";
import { requestExternalLink, type ExternalLinkDecision } from "./confirm.ts";

function pendingDecision() {
  let decide!: (decision: ExternalLinkDecision) => void;
  const promise = new Promise<ExternalLinkDecision>((resolve) => { decide = resolve; });
  return { promise, decide };
}

test.each([
  "https://[invalid",
  "../other.pdf",
  "JaVaScRiPt:alert(1)",
  "file:///etc/passwd",
  "data:text/html,hello",
  "blob:https://example.com/123",
])("blocked destination %s neither prompts nor opens", async (url) => {
  const ask = vi.fn();
  const openExternal = vi.fn();

  expect(await requestExternalLink({ url, ask, openExternal })).toBe("blocked");
  expect(ask).not.toHaveBeenCalled();
  expect(openExternal).not.toHaveBeenCalled();
});

test.each([
  {
    url: "HTTP://EXAMPLE.COM:80",
    href: "http://example.com/",
    origin: "http://example.com",
  },
  {
    url: "HTTPS://trusted.example@REAL.EXAMPLE:8443/a/../my file?q=1#section",
    href: "https://trusted.example@real.example:8443/my%20file?q=1#section",
    origin: "https://real.example:8443",
  },
])("consent shows the real origin $origin and opens only the displayed href", async ({
  url, href, origin,
}) => {
  const prompt = pendingDecision();
  const ask = vi.fn(() => prompt.promise);
  const openExternal = vi.fn(async () => {});

  const result = requestExternalLink({ url, ask, openExternal });
  expect(ask).toHaveBeenCalledExactlyOnceWith({ href, origin });
  expect(openExternal).not.toHaveBeenCalled();

  prompt.decide("open");
  expect(await result).toBe("opened");
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(href);
});

test("cancelling never opens the link or repeats the prompt", async () => {
  const ask = vi.fn().mockResolvedValue("cancel");
  const openExternal = vi.fn();

  const result = await requestExternalLink({ url: "https://example.com/", ask, openExternal });
  expect(result).toBe("cancelled");
  expect(ask).toHaveBeenCalledOnce();
  expect(openExternal).not.toHaveBeenCalled();
});

test("a prompt failure propagates without retrying or opening", async () => {
  const failure = new Error("Prompt failed");
  const ask = vi.fn().mockRejectedValue(failure);
  const openExternal = vi.fn();

  const result = requestExternalLink({ url: "https://example.com/", ask, openExternal });
  await expect(result).rejects.toBe(failure);
  expect(ask).toHaveBeenCalledOnce();
  expect(openExternal).not.toHaveBeenCalled();
});

test("an opener failure propagates without retrying or asking again", async () => {
  const url = "https://example.com/";
  const ask = vi.fn().mockResolvedValue("open");
  const failure = new Error("Opening failed");
  const openExternal = vi.fn().mockRejectedValue(failure);

  await expect(requestExternalLink({ url, ask, openExternal })).rejects.toBe(failure);
  expect(ask).toHaveBeenCalledOnce();
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(url);
});

test("decisions in reverse order apply only to their own destinations", async () => {
  const first = pendingDecision();
  const second = pendingDecision();
  const ask = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const openExternal = vi.fn(async () => {});
  const firstUrl = "https://example.com/first";
  const secondUrl = "https://example.com/second";

  const firstResult = requestExternalLink({ url: firstUrl, ask, openExternal });
  const secondResult = requestExternalLink({ url: secondUrl, ask, openExternal });
  expect(ask).toHaveBeenCalledTimes(2);

  second.decide("cancel");
  expect(await secondResult).toBe("cancelled");
  expect(openExternal).not.toHaveBeenCalled();

  first.decide("open");
  expect(await firstResult).toBe("opened");
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(firstUrl);
});

test("a previously opened URL needs fresh consent every time", async () => {
  const url = "https://example.com/";
  const ask = vi.fn().mockResolvedValueOnce("open").mockResolvedValueOnce("cancel");
  const openExternal = vi.fn(async () => {});

  expect(await requestExternalLink({ url, ask, openExternal })).toBe("opened");
  expect(await requestExternalLink({ url, ask, openExternal })).toBe("cancelled");
  expect(ask).toHaveBeenCalledTimes(2);
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(url);
});
