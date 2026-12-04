import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const children = [];
let stopping = false;

const stopAll = (signal = "SIGTERM") => {
  if (stopping) return;
  stopping = true;

  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill(signal);
    }
  }
};

const start = (args, cwd, name) => {
  const child = spawn(npmCommand, args, {
    cwd,
    env: process.env,
    stdio: "inherit",
  });

  children.push(child);
  child.on("error", (error) => {
    console.error(`Não foi possível iniciar ${name}:`, error.message);
    stopAll();
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;

    if (signal) {
      console.error(`${name} foi encerrado pelo sinal ${signal}.`);
    } else if (code !== 0) {
      console.error(`${name} encerrou com código ${code}.`);
    }

    stopAll();
    process.exitCode = code && code > 0 ? code : 1;
  });
};

process.on("SIGINT", () => stopAll("SIGINT"));
process.on("SIGTERM", () => stopAll("SIGTERM"));

start(["--prefix", "backend", "run", "dev"], rootDir, "Backend");
start(["run", "dev:frontend"], rootDir, "Frontend");
