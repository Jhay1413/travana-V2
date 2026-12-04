import { describe, expect, it } from "vitest";
import { buildClientCreatePayload, type ClientCreateValues } from "./client-create-payload";

const form: ClientCreateValues = {
  clientType: "New Client", title: "", firstName: "Nina", lastName: "Ward", phone: " 07700900222 ", email: "", dob: "",
  houseNumber: "", street: "", city: "", country: "", postcode: "",
};

describe("buildClientCreatePayload", () => {
  it("sends the date of birth under DOB, as the edit form does", () => {
    expect(buildClientCreatePayload({ ...form, dob: "1985-03-09" }).DOB).toBe("1985-03-09");
  });

  it("leaves DOB out when it is blank", () => {
    expect(buildClientCreatePayload(form).DOB).toBeUndefined();
  });

  it("maps the names and trims the phone", () => {
    expect(buildClientCreatePayload(form)).toMatchObject({ firstName: "Nina", surename: "Ward", phoneNumber: "07700900222", badge: "New Client" });
  });
});
