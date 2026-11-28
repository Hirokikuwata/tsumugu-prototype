import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

/** Create a fresh SQLite database for integration tests. */
export default function setup(): void {
  const dbFile = path.resolve(__dirname, "../../prisma/test.db");
  rmSync(dbFile, { force: true });
  rmSync(`${dbFile}-journal`, { force: true });
  rmSync(path.resolve(__dirname, "../../storage-test"), { recursive: true, force: true });
  execSync("npx prisma db push --skip-generate", {
    stdio: "ignore",
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
  });
}
