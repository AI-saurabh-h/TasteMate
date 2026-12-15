const indianNumber = new Intl.NumberFormat("en-IN");

export function formatRupees(paise: number) {
  const amount = BigInt(paise);
  return `₹${indianNumber.format(amount / 100n)}.${String(amount % 100n).padStart(2, "0")}`;
}
