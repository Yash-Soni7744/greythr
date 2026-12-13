import { NextResponse } from "next/server";
import { isAuthorizedPasscode } from "@/lib/auth";
import { getTodayIST } from "@/lib/date-utils";
import { loadState, removeSkipsFromState, updateState } from "@/lib/store";

export async function GET(request: Request) {
  if (!isAuthorizedPasscode(request)) {
    return NextResponse.json({ error: "Invalid passcode" }, { status: 401 });
  }

  try {
    const state = await loadState();
    return NextResponse.json({
      todayIST: getTodayIST(),
      passcodeRequired: Boolean(process.env.APP_PASSCODE?.trim()),
      state,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load state" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!isAuthorizedPasscode(request)) {
    return NextResponse.json({ error: "Invalid passcode" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Valid ?date=YYYY-MM-DD is required" }, { status: 400 });
  }

  try {
    const state = await updateState(
      (s) => removeSkipsFromState(s, [date], "both"),
      `resume: ${date}`
    );
    return NextResponse.json({ todayIST: getTodayIST(), state });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update state" },
      { status: 500 }
    );
  }
}
