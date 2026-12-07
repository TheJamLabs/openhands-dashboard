import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

export function loadFixture(name) {
  return JSON.parse(readFileSync(path.join(fixturesDir, name), "utf8"));
}

class HttpError extends Error {
  constructor(status, body) {
    super(`HTTP ${status}`);
    this.name = "HttpError";
    this.status = status;
    this.body = body ?? null;
  }
}

/**
 * Behavior-oriented double for the CanvasExtensionHost (v1 contract).
 *
 * Routes are keyed by exact path or by a predicate over the request. Each
 * route responds with a fixture body, a programmable HttpError, a simulated
 * network failure, or an optional delay. Every request is recorded so tests
 * can assert exact request shapes (root-relative paths, GET, query params).
 *
 * Options:
 *   routes:      [{ match, respond }] — first match wins.
 *                match: string (exact path), RegExp over the full path+query,
 *                         or predicate fn(request) => boolean.
 *                respond: fn(request) => body | Promise, or a literal body,
 *                         or { httpError: HttpError }, or { networkError: true }.
 *   apiVersion:  host apiVersion to report (default "1").
 *   backendId:   host.backend.id (default "test-backend").
 */
export function createHostDouble(options = {}) {
  const { routes = [], backendId = "test-backend" } = options;
  const apiVersion = "apiVersion" in options ? options.apiVersion : "1";
  const requests = [];
  const pages = new Map();
  let registeredCount = 0;

  function matchRoute(request) {
    const full = request.path + (request.query ? `?${request.query}` : "");
    for (const route of routes) {
      const m = route.match;
      let hit = false;
      if (typeof m === "string") hit = request.path === m;
      else if (m instanceof RegExp) hit = m.test(full) || m.test(request.path);
      else if (typeof m === "function") hit = !!m(request);
      if (hit) return route;
    }
    return null;
  }

  async function request({ method = "GET", path: reqPath, body, headers } = {}) {
    if (typeof reqPath !== "string" || !reqPath.startsWith("/")) {
      throw new HttpError(400, { detail: "path must be root-relative" });
    }
    const [pathname, query] = splitPath(reqPath);
    const record = { method, path: reqPath, pathname, query, body, headers };
    requests.push(record);
    const route = matchRoute(record);
    if (!route) throw new HttpError(404, { detail: `no route for ${reqPath}` });
    const result = typeof route.respond === "function" ? await route.respond(record) : route.respond;
    if (result instanceof HttpError) throw result;
    if (result && result.__networkError) throw new TypeError("Failed to fetch");
    if (result && typeof result.__delay === "number") {
      await new Promise((resolve) => setTimeout(resolve, result.__delay));
      return structuredClone(result.body);
    }
    return structuredClone(result);
  }

  const host = {
    apiVersion,
    extension: { name: "agent-status", version: "0.1.0", resolvedRef: null },
    backend: { id: backendId, kind: "local", orgId: null },
    registerPage(contributionId, mount) {
      registeredCount += 1;
      pages.set(contributionId, mount);
      let unregistered = false;
      return () => {
        if (!unregistered) {
          unregistered = true;
          registeredCount -= 1;
          pages.delete(contributionId);
        }
      };
    },
    navigate() {},
    agentServer: { request },
  };

  return {
    host,
    requests,
    pages,
    get registeredCount() {
      return registeredCount;
    },
    /** Mount the registered page for a contribution id into a fresh container. */
    async mountPage(contributionId, container) {
      const mount = pages.get(contributionId);
      if (!mount) throw new Error(`page ${contributionId} is not registered`);
      const dispose = await mount({ container, path: "/status", navigate() {} });
      return typeof dispose === "function" ? dispose : () => {};
    },
  };
}

function splitPath(reqPath) {
  const qIndex = reqPath.indexOf("?");
  if (qIndex === -1) return [reqPath, ""];
  return [reqPath.slice(0, qIndex), reqPath.slice(qIndex + 1)];
}

export function queryOf(request) {
  return Object.fromEntries(new URLSearchParams(request.query || ""));
}

export { HttpError };

/** Convenience route builders. */
export const routes = {
  json: (match, body) => ({ match, respond: body }),
  httpError: (match, status, body) => ({ match, respond: new HttpError(status, body) }),
  networkError: (match) => ({ match, respond: { __networkError: true } }),
  delayed: (match, body, delay) => ({ match, respond: { __delay: delay, body } }),
};