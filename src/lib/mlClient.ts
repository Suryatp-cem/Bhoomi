import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function getMlServiceUrl(): string {
  return (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
}

function isLocalMlUrl(urlStr: string): { local: boolean; port: number; host: string } {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    const local = host === "127.0.0.1" || host === "localhost" || host === "0.0.0.0";
    const port = u.port ? Number(u.port) : 8000;
    return { local, port: Number.isFinite(port) && port > 0 ? port : 8000, host: host === "localhost" ? "127.0.0.1" : host };
  } catch {
    return { local: false, port: 8000, host: "127.0.0.1" };
  }
}

let bootPromise: Promise<boolean> | null = null;

async function probeHealth(baseUrl: string, timeoutMs = 1500): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/health`, { cache: "no-store", signal: ctrl.signal });
    if (!res.ok) return false;
    const j = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      model_loaded?: boolean;
      irrigation_model?: { loaded?: boolean };
    };
    return j.irrigation_model?.loaded === true || j.model_loaded === true || j.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Ensures the local FastAPI ML service is running when ML_SERVICE_URL points
 * to localhost/127.0.0.1 and the Python venv exists. Safe against concurrent
 * calls via a shared singleton promise.
 */
export async function ensureLocalMlService(): Promise<boolean> {
  const baseUrl = getMlServiceUrl();
  if (await probeHealth(baseUrl, 1200)) return true;

  const { local, port, host } = isLocalMlUrl(baseUrl);
  if (!local) return false;

  if (bootPromise) return bootPromise;

  bootPromise = (async () => {
    try {
      const mlServiceFolder = ["ml-service"].join("");
      const mlDir = path.resolve(/* turbopackIgnore: true */ process.cwd(), mlServiceFolder);
      const venvSegments = [".venv", "bin"];
      const venvUvicorn = path.join(mlDir, ...venvSegments, "uvicorn");
      const venvPython = path.join(mlDir, ...venvSegments, "python");

      if (!fs.existsSync(mlDir) || (!fs.existsSync(venvUvicorn) && !fs.existsSync(venvPython))) {
        return false;
      }

      const cmd = fs.existsSync(venvUvicorn) ? venvUvicorn : venvPython;
      const args = fs.existsSync(venvUvicorn)
        ? ["main:app", "--host", host, "--port", String(port)]
        : ["-m", "uvicorn", "main:app", "--host", host, "--port", String(port)];

      const child = spawn(cmd, args, {
        cwd: mlDir,
        detached: true,
        stdio: "ignore",
        env: { ...process.env },
      });
      child.unref();

      // Poll /health for up to ~20 seconds while model bundle loads into memory
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        if (await probeHealth(baseUrl, 1000)) return true;
        await new Promise((r) => setTimeout(r, 300));
      }
      return false;
    } catch {
      return false;
    } finally {
      bootPromise = null;
    }
  })();

  return bootPromise;
}

/**
 * Fetch wrapper targeting the ML service. If a connection error occurs against
 * a local ML_SERVICE_URL, attempts to auto-start the local FastAPI service once
 * and retries the request.
 */
export async function fetchMlService(
  endpointPath: string,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<Response> {
  const baseUrl = getMlServiceUrl();
  const url = `${baseUrl}${endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`}`;

  const attempt = async (): Promise<Response> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...init,
        cache: "no-store",
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await attempt();
  } catch (err) {
    // Only auto-start on connection failure (not timeout after service responded)
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    const started = await ensureLocalMlService();
    if (!started) throw err;
    return await attempt();
  }
}
