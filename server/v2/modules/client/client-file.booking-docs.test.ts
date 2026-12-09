import { describe, it, expect, vi, beforeEach } from "vitest";

const s3 = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../config/s3", () => ({ s3Client: { send: s3.send }, S3_BUCKET: "bucket" }));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: vi.fn() }));
vi.mock("../../config/database", () => ({ withDbTransaction: vi.fn(async (fn: () => Promise<unknown>) => fn()) }));
vi.mock("./client-file.repository", () => ({
  clientFileRepository: { findById: vi.fn(), create: vi.fn(), remove: vi.fn(), update: vi.fn(), recordBelongsToClient: vi.fn() },
}));
vi.mock("../neon-client/neon-client.repository", () => ({ neonClientRepository: { findById: vi.fn(), findByIdIncludingDeleted: vi.fn() } }));
vi.mock("../booking-checklist/booking-checklist.access", () => ({ assertCanEditChecklist: vi.fn() }));
vi.mock("../booking-checklist/booking-checklist-sync.service", () => ({
  bookingChecklistSync: { syncBooking: vi.fn(), recordHistory: vi.fn() },
  staffActor: vi.fn(),
}));

import { clientFileService } from "./client-file.service";
import { clientFileRepository } from "./client-file.repository";
import { neonClientRepository } from "../neon-client/neon-client.repository";
import { assertCanEditChecklist } from "../booking-checklist/booking-checklist.access";
import { bookingChecklistSync, staffActor } from "../booking-checklist/booking-checklist-sync.service";
import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";

const SCOPE: Scope = { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false };
const BOOKING = "3f6c9a52-1d2b-4e8f-9a41-0b7c5d6e8f10";
const ACTOR = { type: "staff", id: "u1", name: "Sam" } as const;

const PDF = Buffer.from("%PDF-1.7\n....");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const file = (name: string, mimetype: string, buffer: Buffer): Express.Multer.File =>
  ({ originalname: name, mimetype, size: buffer.length, buffer }) as Express.Multer.File;

const created = (over: Record<string, unknown> = {}) => ({
  id: "f1", clientId: "c1", filename: "client-files/1.pdf", originalName: "a.pdf", title: "a.pdf", mimeType: "application/pdf", size: 5,
  category: "Tickets", allocationType: "booking", allocationId: BOOKING, clientVisible: true, uploadedBy: "u1", createdAt: new Date("2026-12-09T10:00:00Z"), ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  s3.send.mockResolvedValue({});
  vi.mocked(neonClientRepository.findById).mockResolvedValue({ id: "c1" } as never);
  vi.mocked(clientFileRepository.recordBelongsToClient).mockResolvedValue(true);
  vi.mocked(clientFileRepository.create).mockImplementation(async (d) => created({ ...d, id: `f${Math.random()}` }) as never);
  vi.mocked(assertCanEditChecklist).mockResolvedValue(undefined);
  vi.mocked(staffActor).mockResolvedValue(ACTOR);
});

describe("uploadToBooking", () => {
  it("stores every file in the section's canonical category, linked to the booking, visible to the client, then notes history and syncs", async () => {
    const out = await clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF), file("b.jpg", "image/jpeg", JPEG)], "tickets", SCOPE);
    expect(out.files).toHaveLength(2);
    expect(clientFileRepository.create).toHaveBeenCalledTimes(2);
    expect(vi.mocked(clientFileRepository.create).mock.calls[0]?.[0]).toMatchObject({
      clientId: "c1", category: "Tickets", allocationType: "booking", allocationId: BOOKING, clientVisible: true, uploadedBy: "u1",
    });
    expect(bookingChecklistSync.recordHistory).toHaveBeenCalledWith(BOOKING, [expect.objectContaining({ what: "Tickets: 2 files uploaded" })], ACTOR);
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledWith(BOOKING, ACTOR);
  });

  it.each(["boarding", "vouchers", "confirmation"] as const)("the %s section", async (section) => {
    await clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF)], section, SCOPE);
    expect(vi.mocked(clientFileRepository.create).mock.calls[0]?.[0].category).toMatch(/Boarding passes|Hotel vouchers|Booking confirmation/);
  });

  it("a bad or missing section is a 400 and nothing is stored (other cannot be uploaded to)", async () => {
    for (const section of ["other", "nope", undefined, ""]) {
      await expect(clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF)], section, SCOPE)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(s3.send).not.toHaveBeenCalled();
  });

  it("no files is a 400", async () => {
    await expect(clientFileService.uploadToBooking("c1", BOOKING, [], "tickets", SCOPE)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("validates EVERY file before storing any: one bad file names itself and nothing is stored", async () => {
    await expect(
      clientFileService.uploadToBooking("c1", BOOKING, [file("good.pdf", "application/pdf", PDF), file("notes.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", PDF)], "tickets", SCOPE),
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('"notes.docx"') });
    expect(s3.send).not.toHaveBeenCalled();
    expect(clientFileRepository.create).not.toHaveBeenCalled();
  });

  it("a file whose bytes do not match its type is refused by name (a renamed .exe)", async () => {
    await expect(
      clientFileService.uploadToBooking("c1", BOOKING, [file("fake.pdf", "application/pdf", Buffer.from("MZ\x90\x00 not a pdf"))], "tickets", SCOPE),
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('"fake.pdf"') });
    expect(s3.send).not.toHaveBeenCalled();
  });

  it("a type and extension that disagree are refused", async () => {
    await expect(clientFileService.uploadToBooking("c1", BOOKING, [file("a.png", "application/pdf", PDF)], "tickets", SCOPE)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("if a later store fails, the files already stored are removed and the request fails", async () => {
    s3.send.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("s3 down")).mockResolvedValue({});
    await expect(
      clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF), file("b.pdf", "application/pdf", PDF)], "tickets", SCOPE),
    ).rejects.toThrow("s3 down");
    const kinds = s3.send.mock.calls.map((c) => (c[0] as { constructor: { name: string } }).constructor.name);
    expect(kinds).toEqual(["PutObjectCommand", "PutObjectCommand", "DeleteObjectCommand"]);
    expect(clientFileRepository.create).not.toHaveBeenCalled();
    expect(bookingChecklistSync.syncBooking).not.toHaveBeenCalled();
  });

  it("if the database insert fails, every stored object is removed", async () => {
    vi.mocked(clientFileRepository.create).mockRejectedValue(new Error("db down"));
    await expect(
      clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF), file("b.pdf", "application/pdf", PDF)], "tickets", SCOPE),
    ).rejects.toThrow("db down");
    const kinds = s3.send.mock.calls.map((c) => (c[0] as { constructor: { name: string } }).constructor.name);
    expect(kinds.filter((k) => k === "DeleteObjectCommand")).toHaveLength(2);
  });

  it("404 for a client the caller cannot see, and for a booking that is not that client's: nothing stored", async () => {
    vi.mocked(neonClientRepository.findById).mockResolvedValue(undefined as never);
    await expect(clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF)], "tickets", SCOPE)).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(neonClientRepository.findById).mockResolvedValue({ id: "c1" } as never);
    vi.mocked(clientFileRepository.recordBelongsToClient).mockResolvedValue(false);
    await expect(clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF)], "tickets", SCOPE)).rejects.toMatchObject({ statusCode: 404 });
    expect(clientFileRepository.recordBelongsToClient).toHaveBeenCalledWith("booking", BOOKING, "c1");
    expect(s3.send).not.toHaveBeenCalled();
  });

  it("403 from the edit rule (read-only role or another shop's booking) stops everything", async () => {
    vi.mocked(assertCanEditChecklist).mockRejectedValue(new AppError("Forbidden", 403));
    await expect(clientFileService.uploadToBooking("c1", BOOKING, [file("a.pdf", "application/pdf", PDF)], "tickets", SCOPE)).rejects.toMatchObject({ statusCode: 403 });
    expect(assertCanEditChecklist).toHaveBeenCalledWith(SCOPE, BOOKING);
    expect(s3.send).not.toHaveBeenCalled();
  });
});

describe("updateFile (PATCH /client-files/:id)", () => {
  beforeEach(() => {
    vi.mocked(clientFileRepository.findById).mockResolvedValue(created() as never);
    vi.mocked(clientFileRepository.update).mockImplementation(async (_id, patch) => created(patch) as never);
  });

  it("hiding a file from the client updates the row, notes it in history and syncs the booking", async () => {
    const out = await clientFileService.updateFile("f1", { clientVisible: false }, SCOPE);
    expect(clientFileRepository.update).toHaveBeenCalledWith("f1", { clientVisible: false });
    expect(out.clientVisible).toBe(false);
    expect(bookingChecklistSync.recordHistory).toHaveBeenCalledWith(BOOKING, [expect.objectContaining({ what: "Hidden from client" })], ACTOR);
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledWith(BOOKING, ACTOR);
    expect(assertCanEditChecklist).toHaveBeenCalledWith(SCOPE, BOOKING);
  });

  it("moving to another section sets the canonical category (other clears it)", async () => {
    await clientFileService.updateFile("f1", { section: "boarding" }, SCOPE);
    expect(clientFileRepository.update).toHaveBeenLastCalledWith("f1", { category: "Boarding passes" });
    await clientFileService.updateFile("f1", { section: "other" }, SCOPE);
    expect(clientFileRepository.update).toHaveBeenLastCalledWith("f1", { category: null });
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledTimes(2);
  });

  it("a file of a client the caller cannot see is a 404", async () => {
    vi.mocked(neonClientRepository.findById).mockResolvedValue(undefined as never);
    await expect(clientFileService.updateFile("f1", { clientVisible: false }, SCOPE)).rejects.toMatchObject({ statusCode: 404 });
    expect(clientFileRepository.update).not.toHaveBeenCalled();
  });

  it("a refused edit (403) changes nothing", async () => {
    vi.mocked(assertCanEditChecklist).mockRejectedValue(new AppError("Forbidden", 403));
    await expect(clientFileService.updateFile("f1", { clientVisible: false }, SCOPE)).rejects.toMatchObject({ statusCode: 403 });
    expect(clientFileRepository.update).not.toHaveBeenCalled();
  });

  it("a file that is not on a booking can still be shared or hidden, without touching any checklist", async () => {
    vi.mocked(clientFileRepository.findById).mockResolvedValue(created({ allocationType: "quote", allocationId: "q1" }) as never);
    await clientFileService.updateFile("f1", { clientVisible: false }, SCOPE);
    expect(clientFileRepository.update).toHaveBeenCalled();
    expect(assertCanEditChecklist).not.toHaveBeenCalled();
    expect(bookingChecklistSync.syncBooking).not.toHaveBeenCalled();
  });
});

describe("delete and the existing single upload sync the booking", () => {
  it("deleting a booking file notes it and syncs", async () => {
    vi.mocked(clientFileRepository.findById).mockResolvedValue(created() as never);
    await clientFileService.delete("f1", SCOPE);
    expect(clientFileRepository.remove).toHaveBeenCalledWith("f1");
    expect(bookingChecklistSync.recordHistory).toHaveBeenCalledWith(BOOKING, [expect.objectContaining({ what: "a.pdf deleted" })], ACTOR);
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledWith(BOOKING, ACTOR);
  });

  it("deleting a file that is not on a booking does not touch the checklist", async () => {
    vi.mocked(clientFileRepository.findById).mockResolvedValue(created({ allocationType: null, allocationId: null }) as never);
    await clientFileService.delete("f1", SCOPE);
    expect(bookingChecklistSync.syncBooking).not.toHaveBeenCalled();
  });

  it("the old single upload to a booking syncs it too", async () => {
    vi.mocked(clientFileRepository.create).mockResolvedValue(created() as never);
    await clientFileService.upload("c1", file("a.pdf", "application/pdf", PDF), { category: "Tickets", allocationType: "booking", allocationId: BOOKING }, SCOPE);
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledWith(BOOKING, ACTOR);
  });
});
