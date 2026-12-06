export function activate(host) {
  if (!host || host.apiVersion !== "1") {
    throw new Error("agent-status requires Canvas host API version 1");
  }
  const unregister = host.registerPage("status", () => {});
  return unregister;
}