// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { contactLinkRepository } from "./contact-link.repository";
import { truncateAll, makeClient, makeOrg } from "../../test/factories";

let org: { id: string };

beforeEach(async () => {
  await truncateAll();
  org = await makeOrg();
});

// What a send to the profile number relies on when it re-links a client.
describe("contactLinkRepository.link - re-linking", () => {
  it("moves the client to the new contact and leaves the old contact unlinked", async () => {
    const client = await makeClient();
    await contactLinkRepository.link(org.id, "old", client.id, null);
    await contactLinkRepository.link(org.id, "new", client.id, null);
    expect((await contactLinkRepository.findByClient(org.id, client.id))?.sendsevenContactId).toBe("new");
    expect(await contactLinkRepository.findByContact(org.id, "old")).toBeNull();
  });

  it("is scoped to the agency", async () => {
    const other = await makeOrg();
    const client = await makeClient();
    await contactLinkRepository.link(other.id, "old", client.id, null);
    await contactLinkRepository.link(org.id, "new", client.id, null);
    expect((await contactLinkRepository.findByClient(other.id, client.id))?.sendsevenContactId).toBe("old");
  });
});
