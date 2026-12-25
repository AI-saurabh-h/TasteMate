import process from "node:process";

export async function readPassword(minimum) {
  if (process.stdin.isTTY)
    throw new Error("Supply the password through stdin.");
  process.stdin.setEncoding("utf8");
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 258) throw new Error("Password is too long.");
  }
  const password = input.replace(/\r?\n$/, "");
  if (
    password.length < minimum ||
    password.length > 256 ||
    /[\r\n]/u.test(password)
  )
    throw new Error(
      `Choose a single-line password between ${minimum} and 256 characters.`,
    );
  return password;
}
