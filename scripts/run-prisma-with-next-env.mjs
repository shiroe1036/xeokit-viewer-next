import nextEnv from "@next/env";
import { spawn } from "node:child_process";
import path from "node:path";

const { loadEnvConfig } = nextEnv;

const projectDir = process.cwd();

loadEnvConfig(projectDir, process.env.NODE_ENV !== "production");

const prismaArgs = process.argv.slice(2);

if (prismaArgs.length === 0) {
  console.error("Missing Prisma arguments.");
  process.exit(1);
}

const prismaBin = path.join(projectDir, "node_modules", ".bin", "prisma");
const child = spawn(prismaBin, prismaArgs, {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
