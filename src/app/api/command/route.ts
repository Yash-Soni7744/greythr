import { NextResponse } from "next/server";
import { isAuthorizedPasscode } from "@/lib/auth";
import { getTodayIST } from "@/lib/date-utils";
import { parseCommandWithOptionalAI } from "@/lib/nl-parser";
import { applyParsedCommand } from "@/lib/store";

export async function POST(request: Request) {
  if (!isAuthorizedPasscode(request)) {
    return NextResponse.json({ error: "Invalid passcode" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { text?: string };
    const text = (body.text ?? "").trim();
    if (!text) {
      return NextResponse.json({ error: "Please enter a command." }, { status: 400 });
    }

    const parsed = await parseCommandWithOptionalAI(text);
    const { state, reply } = await applyParsedCommand(parsed, text);

    return NextResponse.json({
      todayIST: getTodayIST(),
      parsed,
      reply,
      state,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Command failed" },
      { status: 500 }
    );
  }
}
