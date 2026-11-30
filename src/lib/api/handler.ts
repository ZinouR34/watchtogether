import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { AppError, type ApiErrorBody } from "@/lib/errors";
import { getAppOrigin } from "@/lib/http";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence in depth (session cookies are already SameSite=Lax): state-changing
 * requests from browsers must come from our own origin.
 */
export function assertSameOrigin(request: Request) {
  if (SAFE_METHODS.has(request.method)) return;
  const origin = request.headers.get("origin");
  if (origin) {
    const allowed = new Set([getAppOrigin(), new URL(request.url).origin]);
    if (!allowed.has(origin)) throw new AppError("BAD_ORIGIN");
    return;
  }
  // No Origin header: only non-browser clients omit it. Browsers always send
  // Sec-Fetch-Site; reject anything that says it is cross-site.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new AppError("BAD_ORIGIN");
}

export function errorResponse(error: unknown): NextResponse<ApiErrorBody> {
  if (error instanceof AppError) {
    const headers: Record<string, string> = {};
    if (error.code === "RATE_LIMITED" && typeof error.details?.retryAfter === "number") {
      headers["Retry-After"] = String(error.details.retryAfter);
    }
    return NextResponse.json(
      { error: { code: error.code, message: error.message, details: error.details } },
      { status: error.status, headers },
    );
  }
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) {
      const key = issue.path.join(".") || "_";
      fields[key] ??= issue.message;
    }
    const first = error.issues[0]?.message;
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: first ?? "Invalid input.", details: { fields } } },
      { status: 400 },
    );
  }
  console.error("[api] unhandled error", error);
  const internal = new AppError("INTERNAL");
  return NextResponse.json({ error: { code: internal.code, message: internal.message } }, { status: 500 });
}

/** Parse a JSON body, mapping malformed JSON to a 400 instead of a 500. */
export async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    throw new AppError("VALIDATION_ERROR", { message: "Expected a JSON request body." });
  }
  try {
    return await request.json();
  } catch {
    throw new AppError("VALIDATION_ERROR", { message: "Malformed JSON body." });
  }
}

type RouteContext<P> = { params: Promise<P> };

/** Wrap a route handler with origin checks and uniform error handling. */
export function apiRoute<P = Record<string, never>>(
  handler: (request: NextRequest, context: RouteContext<P>) => Promise<Response>,
) {
  return async (request: NextRequest, context: RouteContext<P>) => {
    try {
      assertSameOrigin(request);
      const response = await handler(request, context);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      return errorResponse(error);
    }
  };
}
