export const reset = "2030-01-02T00:00:00.000Z";
export const now = Date.parse("2030-01-01T00:00:00.000Z");

export function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 });
}

export function statusResponse(status: number): Response {
  return new Response("", { status });
}

export function namedError(name: string): Error {
  const error = new Error("failed");
  error.name = name;
  return error;
}
