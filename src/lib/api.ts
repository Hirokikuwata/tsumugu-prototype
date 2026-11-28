import { NextResponse } from "next/server";
import type { ZodError } from "zod";

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export function validationError(error: ZodError): NextResponse {
  return NextResponse.json({ error: "入力内容が正しくありません", issues: error.issues.map((i) => i.message) }, { status: 400 });
}
