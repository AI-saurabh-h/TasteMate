import { formatRupees } from "./guest-money";

it("shows paise only for fractional menu prices", () => {
  expect(formatRupees(13500)).toBe("₹135");
  expect(formatRupees(13505)).toBe("₹135.05");
  expect(formatRupees(13550)).toBe("₹135.50");
});
